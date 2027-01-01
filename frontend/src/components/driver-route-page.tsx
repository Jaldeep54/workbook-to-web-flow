import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, Loader2, MapPin, Navigation, Phone, Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { RouteMap } from "@/components/route-map-lazy";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ApiError } from "@/services/api-client";
import { googleMapsDirectionsUrl } from "@/lib/domain";
import { dateLabel, num } from "@/lib/format";
import { routeLinkApi, type RoutePlan, type RouteStop } from "@/services/route-plan.service";

/** How often the driver's screen re-checks the route (the office may mark stops too). */
const REFRESH_MS = 15_000;

/**
 * What a driver sees when they open the WhatsApp link: the stops in delivery
 * order, the next destination, a navigate button, and OK once it's delivered.
 * No login — the link itself is the credential.
 */
export function DriverRoutePage({ token }: { token: string }) {
  const qc = useQueryClient();
  const queryKey = ["route_link", token];
  const [confirming, setConfirming] = useState<RouteStop | null>(null);

  const {
    data: plan,
    error,
    isLoading,
  } = useQuery({
    queryKey,
    queryFn: () => routeLinkApi.get(token),
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
    // A closed/expired/unknown link is final; retrying won't change that.
    retry: (count, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && count < 2,
  });

  const complete = useMutation({
    mutationFn: (stopId: string) => routeLinkApi.complete(token, stopId),
    onSuccess: (next) => {
      qc.setQueryData(queryKey, next);
      toast.success("Marked as delivered");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const undo = useMutation({
    mutationFn: (stopId: string) => routeLinkApi.undo(token, stopId),
    onSuccess: (next) => {
      qc.setQueryData(queryKey, next);
      toast.success("Delivery undone");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) {
    return (
      <Screen>
        <div className="grid min-h-[60vh] place-items-center">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      </Screen>
    );
  }

  if (error || !plan) {
    const gone = error instanceof ApiError && (error.status === 410 || error.status === 404);
    return (
      <Screen>
        <div className="grid min-h-[60vh] place-items-center text-center">
          <div>
            <MapPin className="mx-auto size-8 text-muted-foreground/60" />
            <h1 className="mt-3 text-lg font-semibold">
              {gone ? "This route isn't available" : "Couldn't load the route"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {error?.message ?? "Please check your connection and try again."}
            </p>
            {gone ? (
              <p className="mt-2 text-sm text-muted-foreground">Ask the office for a new link.</p>
            ) : (
              <Button className="mt-4" onClick={() => void qc.invalidateQueries({ queryKey })}>
                Try again
              </Button>
            )}
          </div>
        </div>
      </Screen>
    );
  }

  const next = plan.stops.find((s) => s.id === plan.next_stop_id) ?? null;
  const busy = complete.isPending || undo.isPending;

  return (
    <Screen>
      <header className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold">{plan.name}</h1>
            <p className="text-sm text-muted-foreground">
              {dateLabel(plan.plan_date)}
              {plan.driver_name ? ` · ${plan.driver_name}` : ""} · {plan.total_distance_km} km
              {plan.total_duration_min != null ? ` · ~${formatMinutes(plan.total_duration_min)} drive` : ""}
            </p>
          </div>
          <p className="shrink-0 text-right text-sm font-semibold">
            {plan.progress.delivered}/{plan.progress.total}
            <span className="block text-xs font-normal text-muted-foreground">delivered</span>
          </p>
        </div>
        <Progress value={plan.progress.percent} className="h-2.5" />
      </header>

      {next ? (
        <NextStopCard
          stop={next}
          busy={busy}
          onDelivered={() => setConfirming(next)}
          remaining={plan.progress.pending}
        />
      ) : (
        <div className="rounded-xl border border-green-300 bg-green-50 p-5 text-center text-green-900">
          <CheckCircle2 className="mx-auto size-9" />
          <p className="mt-2 text-lg font-semibold">All deliveries done</p>
          <p className="text-sm">Thank you — the office has been updated.</p>
        </div>
      )}

      <section className="h-64 overflow-hidden rounded-xl border">
        <RouteMap godown={plan.godown} stops={plan.stops} nextStopId={plan.next_stop_id} />
      </section>

      <section>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          All stops
        </h2>
        <ol className="space-y-2">
          <li className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-foreground text-xs font-bold text-background">
              G
            </span>
            <span className="font-medium">Start: {plan.godown.name}</span>
          </li>
          {plan.stops.map((stop) => (
            <StopRow
              key={stop.id}
              stop={stop}
              isNext={stop.id === plan.next_stop_id}
              busy={busy}
              onDelivered={() => setConfirming(stop)}
              onUndo={() => undo.mutate(stop.id)}
            />
          ))}
        </ol>
      </section>

      <AlertDialog open={!!confirming} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark as delivered?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirming?.shop_name} (stop {confirming?.sequence}) will be marked delivered and the
              office will see it straight away.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not yet</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirming) complete.mutate(confirming.id);
                setConfirming(null);
              }}
            >
              OK, delivered
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Screen>
  );
}

function formatMinutes(total: number): string {
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
}

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-xl space-y-5 px-4 py-5">{children}</main>
    </div>
  );
}

function NextStopCard({
  stop,
  busy,
  remaining,
  onDelivered,
}: {
  stop: RouteStop;
  busy: boolean;
  remaining: number;
  onDelivered: () => void;
}) {
  return (
    <section className="rounded-xl border-2 border-primary bg-primary/5 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-primary">
        Next delivery · stop {stop.sequence} · {remaining} left
      </p>
      <h2 className="mt-1 text-xl font-bold leading-tight">{stop.shop_name}</h2>
      {stop.label_name && <p className="text-sm text-muted-foreground">{stop.label_name}</p>}
      {stop.address && <p className="mt-1 text-sm">{stop.address}</p>}
      <p className="mt-1 text-sm text-muted-foreground">
        {num(stop.total_qty)} units · order #{stop.order_no} · {stop.distance_from_previous_km} km
        {stop.duration_from_previous_min != null
          ? ` (~${formatMinutes(stop.duration_from_previous_min)})`
          : ""}{" "}
        from previous
      </p>

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button asChild size="lg" variant="outline">
          <a
            href={googleMapsDirectionsUrl(stop.latitude, stop.longitude)}
            target="_blank"
            rel="noreferrer"
          >
            <Navigation className="size-4" /> Navigate
          </a>
        </Button>
        {stop.mobile ? (
          <Button asChild size="lg" variant="outline">
            <a href={`tel:${stop.mobile}`}>
              <Phone className="size-4" /> Call shop
            </a>
          </Button>
        ) : (
          <span />
        )}
        <Button
          size="lg"
          className="col-span-2 h-14 bg-green-600 text-lg text-white hover:bg-green-700"
          disabled={busy}
          onClick={onDelivered}
        >
          <Check className="size-5" /> OK — delivered
        </Button>
      </div>
    </section>
  );
}

function StopRow({
  stop,
  isNext,
  busy,
  onDelivered,
  onUndo,
}: {
  stop: RouteStop;
  isNext: boolean;
  busy: boolean;
  onDelivered: () => void;
  onUndo: () => void;
}) {
  const delivered = stop.status === "Delivered";
  const cancelled = stop.status === "Cancelled";
  return (
    <li
      className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${
        isNext ? "border-primary bg-primary/5" : ""
      } ${delivered || cancelled ? "opacity-70" : ""}`}
    >
      <span
        className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${
          delivered
            ? "bg-green-600"
            : cancelled
              ? "bg-red-600"
              : isNext
                ? "bg-primary"
                : "bg-gray-500"
        }`}
      >
        {delivered ? <Check className="size-4" /> : stop.sequence}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm font-medium ${delivered ? "line-through" : ""}`}>
          {stop.shop_name}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {cancelled ? "Order cancelled" : stop.address || `${num(stop.total_qty)} units`}
        </p>
      </div>
      {delivered ? (
        <button
          type="button"
          disabled={busy}
          onClick={onUndo}
          className="flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50"
        >
          <Undo2 className="size-3.5" /> Undo
        </button>
      ) : cancelled ? null : (
        <div className="flex shrink-0 gap-1">
          <Button asChild size="icon" variant="ghost" aria-label={`Navigate to ${stop.shop_name}`}>
            <a
              href={googleMapsDirectionsUrl(stop.latitude, stop.longitude)}
              target="_blank"
              rel="noreferrer"
            >
              <Navigation className="size-4" />
            </a>
          </Button>
          <Button
            size="icon"
            variant="ghost"
            disabled={busy}
            onClick={onDelivered}
            aria-label={`Mark ${stop.shop_name} delivered`}
          >
            <Check className="size-4 text-green-600" />
          </Button>
        </div>
      )}
    </li>
  );
}

export type { RoutePlan };
