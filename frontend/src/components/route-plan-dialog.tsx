import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Check, Copy, ExternalLink, MapPinOff, MessageCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { GodownForm } from "@/components/godown-form";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { dateLabel } from "@/lib/format";
import {
  routeLinkUrl,
  routePlansApi,
  whatsappShareUrl,
  type RoutePlan,
  type SkippedOrder,
} from "@/services/route-plan.service";

export type RouteCandidate = {
  orderId: string;
  shopName: string;
  orderNo: number;
  hasLocation: boolean;
};

/**
 * "Generate optimized route plan": takes the orders ticked on the delivery
 * sheet, builds the shortest route from the godown, and hands back a link to
 * share with the driver over WhatsApp.
 */
export function RoutePlanDialog({
  open,
  onOpenChange,
  candidates,
  date,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidates: RouteCandidate[];
  date: string;
}) {
  const qc = useQueryClient();
  const { data: godown, isLoading: godownLoading } = useQuery({
    queryKey: ["route_godown"],
    queryFn: routePlansApi.godown,
    enabled: open,
  });
  const [editingGodown, setEditingGodown] = useState(false);
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [result, setResult] = useState<{ plan: RoutePlan; skipped: SkippedOrder[] } | null>(null);
  const [copied, setCopied] = useState(false);

  // A fresh plan each time the dialog opens.
  useEffect(() => {
    if (open) {
      setResult(null);
      setEditingGodown(false);
      setCopied(false);
    }
  }, [open]);

  const missingLocation = candidates.filter((c) => !c.hasLocation);
  const routable = candidates.length - missingLocation.length;

  const generate = useMutation({
    mutationFn: () =>
      routePlansApi.create({
        order_ids: candidates.map((c) => c.orderId),
        date,
        driver_name: driverName.trim() || undefined,
        driver_phone: driverPhone.trim() || undefined,
      }),
    onSuccess: (data) => {
      setResult(data);
      void qc.invalidateQueries({ queryKey: ["route_plans"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const link = result?.plan.token ? routeLinkUrl(result.plan.token) : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast.success("Link copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy — select the link and copy it manually");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {result ? "Route ready to share" : "Generate optimized route plan"}
          </DialogTitle>
          <DialogDescription>
            {result
              ? `${result.plan.stops.length} stops · about ${result.plan.total_distance_km} km${result.plan.total_duration_min != null ? ` · ~${result.plan.total_duration_min} min drive` : ""}, starting from ${result.plan.godown.name}${result.plan.distance_source === "road" ? " (by road)" : " (straight-line estimate)"}`
              : `${candidates.length} orders selected for ${dateLabel(date)}. The route starts at the godown and visits every shop once, in the shortest order.`}
          </DialogDescription>
        </DialogHeader>

        {!result && (
          <div className="space-y-5">
            {missingLocation.length > 0 && (
              <div className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <MapPinOff className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-medium">
                    {missingLocation.length} shop{missingLocation.length > 1 ? "s have" : " has"} no
                    map location and will be left out:
                  </p>
                  <p className="mt-0.5">{missingLocation.map((c) => c.shopName).join(", ")}</p>
                  <p className="mt-1 text-xs">
                    Add their location on the Shops page to include them.
                  </p>
                </div>
              </div>
            )}

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-medium">Starting point</h3>
                {godown && !editingGodown && (
                  <Button variant="ghost" size="sm" onClick={() => setEditingGodown(true)}>
                    Change
                  </Button>
                )}
              </div>
              {godownLoading ? (
                <p className="text-sm text-muted-foreground">Loading…</p>
              ) : godown && !editingGodown ? (
                <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
                  <span className="font-medium">{godown.name}</span>
                  <span className="ml-2 text-muted-foreground">
                    {godown.latitude.toFixed(5)}, {godown.longitude.toFixed(5)}
                  </span>
                </p>
              ) : (
                <div className="rounded-md border p-3">
                  {!godown && (
                    <p className="mb-3 text-sm text-muted-foreground">
                      Set your godown's location once — every route starts from here.
                    </p>
                  )}
                  <GodownForm initial={godown ?? null} onSaved={() => setEditingGodown(false)} />
                </div>
              )}
            </section>

            <section className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="driver-name">Driver name (optional)</Label>
                <Input
                  id="driver-name"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="e.g. Ramesh"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="driver-phone">Driver WhatsApp number (optional)</Label>
                <Input
                  id="driver-phone"
                  inputMode="tel"
                  value={driverPhone}
                  onChange={(e) => setDriverPhone(e.target.value)}
                  placeholder="10-digit mobile"
                />
              </div>
            </section>

            <Button
              className="w-full"
              disabled={!godown || editingGodown || routable === 0 || generate.isPending}
              onClick={() => generate.mutate()}
            >
              {generate.isPending
                ? "Optimizing route…"
                : `Generate route for ${routable} shop${routable === 1 ? "" : "s"}`}
            </Button>
          </div>
        )}

        {result && (
          <div className="space-y-5">
            {result.skipped.length > 0 && (
              <div className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-medium">Not included in the route:</p>
                  <ul className="mt-0.5 list-disc pl-4">
                    {result.skipped.map((s) => (
                      <li key={s.order_id}>
                        {s.shop_name ?? "Unknown shop"} — {s.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <section className="space-y-2">
              <h3 className="text-sm font-medium">Delivery order</h3>
              <ol className="divide-y rounded-md border text-sm">
                <li className="flex items-center gap-3 bg-muted/40 px-3 py-2">
                  <span className="grid size-6 place-items-center rounded-full bg-foreground text-xs font-bold text-background">
                    G
                  </span>
                  <span className="font-medium">{result.plan.godown.name}</span>
                  <span className="ml-auto text-muted-foreground">start</span>
                </li>
                {result.plan.stops.map((stop) => (
                  <li key={stop.id} className="flex items-center gap-3 px-3 py-2">
                    <span className="grid size-6 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                      {stop.sequence}
                    </span>
                    <span className="font-medium">{stop.shop_name}</span>
                    <span className="ml-auto text-muted-foreground">
                      +{stop.distance_from_previous_km} km
                    </span>
                  </li>
                ))}
              </ol>
            </section>

            <section className="space-y-2">
              <h3 className="text-sm font-medium">Driver link</h3>
              <div className="flex gap-2">
                <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
                <Button variant="outline" onClick={copy} aria-label="Copy link">
                  {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
                </Button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Button asChild className="bg-green-600 text-white hover:bg-green-700">
                  <a
                    href={whatsappShareUrl(result.plan, driverPhone)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <MessageCircle className="size-4" /> Share on WhatsApp
                  </a>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/route-plans/$planId" params={{ planId: result.plan.id }}>
                    <ExternalLink className="size-4" /> Track progress
                  </Link>
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Anyone with this link can open the route and mark deliveries, so share it only with
                the driver. You can close it any time from the Delivery routes page.
              </p>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
