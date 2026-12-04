import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Lock, LockOpen, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/app-shell";
import { RequirePermission } from "@/components/require-permission";
import {
  PlanStateBadge,
  ProgressBar,
  ShareButtons,
  StopStatusBadge,
  TRACKER_REFRESH_MS,
} from "@/components/route-plan-parts";
import { RouteMap } from "@/components/route-map-lazy";
import { StatCard } from "@/components/stat-card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { RESOURCES, usePermissions } from "@/hooks/usePermissions";
import { dateLabel, num } from "@/lib/format";
import { routePlansApi } from "@/services/route-plan.service";

export const Route = createFileRoute("/_authenticated/route-plans/$planId")({
  component: () => (
    <RequirePermission resource={RESOURCES.routePlans}>
      <RoutePlanTracker />
    </RequirePermission>
  ),
});

const timeLabel = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—";

function RoutePlanTracker() {
  const { planId } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { can } = usePermissions();
  const queryKey = ["route_plans", planId];

  const {
    data: plan,
    isLoading,
    error,
  } = useQuery({
    queryKey,
    queryFn: () => routePlansApi.get(planId),
    refetchInterval: TRACKER_REFRESH_MS,
  });

  const setStatus = useMutation({
    mutationFn: (status: "Active" | "Closed") => routePlansApi.update(planId, { status }),
    onSuccess: (next) => {
      qc.setQueryData(queryKey, next);
      void qc.invalidateQueries({ queryKey: ["route_plans"] });
      toast.success(next.status === "Closed" ? "Driver link closed" : "Driver link reopened");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: () => routePlansApi.remove(planId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["route_plans"] });
      toast.success("Route deleted");
      void navigate({ to: "/route-plans" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) return <p className="py-10 text-center text-muted-foreground">Loading route…</p>;
  if (error || !plan) {
    return (
      <p className="py-10 text-center text-muted-foreground">
        {error?.message ?? "Route not found."}
      </p>
    );
  }

  const next = plan.stops.find((s) => s.id === plan.next_stop_id);

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
        <Link to="/route-plans">
          <ArrowLeft className="size-4" /> All routes
        </Link>
      </Button>

      <PageHeader
        title={plan.name}
        description={`${dateLabel(plan.plan_date)}${plan.driver_name ? ` · Driver ${plan.driver_name}` : ""} · ${plan.stops.length} stops · ${plan.total_distance_km} km from ${plan.godown.name}`}
        actions={
          <>
            <ShareButtons plan={plan} />
            {can(RESOURCES.routePlans, "update") && (
              <Button
                variant="outline"
                disabled={setStatus.isPending}
                onClick={() => setStatus.mutate(plan.status === "Active" ? "Closed" : "Active")}
              >
                {plan.status === "Active" ? (
                  <>
                    <Lock className="size-4" /> Close link
                  </>
                ) : (
                  <>
                    <LockOpen className="size-4" /> Reopen link
                  </>
                )}
              </Button>
            )}
            {can(RESOURCES.routePlans, "delete") && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" aria-label="Delete route">
                    <Trash2 className="size-4 text-destructive" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this route?</AlertDialogTitle>
                    <AlertDialogDescription>
                      The driver's link stops working. Orders already marked delivered stay
                      delivered.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Keep it</AlertDialogCancel>
                    <AlertDialogAction onClick={() => remove.mutate()}>Delete</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Shops covered"
          value={`${plan.progress.delivered} / ${plan.progress.total}`}
          tone="positive"
        />
        <StatCard label="Pending" value={String(plan.progress.pending)} tone="accent" />
        <StatCard label="Status" value={plan.progress.state} />
        <StatCard
          label="Next destination"
          value={next ? `${next.sequence}. ${next.shop_name}` : "All done"}
        />
      </div>

      <div className="surface-card mb-6 flex flex-wrap items-center gap-4 p-4">
        <div className="min-w-48 flex-1">
          <ProgressBar plan={plan} />
        </div>
        <PlanStateBadge plan={plan} />
        <p className="text-xs text-muted-foreground">Refreshes automatically every 10 seconds</p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_1.2fr]">
        <div className="surface-card h-[420px] overflow-hidden xl:h-auto xl:min-h-[420px]">
          <RouteMap godown={plan.godown} stops={plan.stops} nextStopId={plan.next_stop_id} />
        </div>

        <div className="surface-card overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 text-right">#</TableHead>
                <TableHead>Shop</TableHead>
                <TableHead className="text-right">Order</TableHead>
                <TableHead className="text-right">Units</TableHead>
                <TableHead className="text-right">+km</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plan.stops.map((stop) => (
                <TableRow
                  key={stop.id}
                  className={stop.id === plan.next_stop_id ? "bg-primary/5" : ""}
                >
                  <TableCell className="num text-right text-muted-foreground">
                    {stop.sequence}
                  </TableCell>
                  <TableCell>
                    <p className="font-medium">{stop.shop_name}</p>
                    {stop.address && (
                      <p className="max-w-64 truncate text-xs text-muted-foreground">
                        {stop.address}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="num text-right">{stop.order_no}</TableCell>
                  <TableCell className="num text-right">{num(stop.total_qty)}</TableCell>
                  <TableCell className="num text-right">{stop.distance_from_previous_km}</TableCell>
                  <TableCell>
                    <StopStatusBadge status={stop.status} />
                  </TableCell>
                  <TableCell className="num text-muted-foreground">
                    {stop.status === "Delivered" ? timeLabel(stop.completed_at) : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </>
  );
}
