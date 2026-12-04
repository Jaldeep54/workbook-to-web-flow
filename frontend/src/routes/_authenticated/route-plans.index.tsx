import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Route as RouteIcon, Warehouse } from "lucide-react";
import { useState } from "react";

import { PageHeader } from "@/components/app-shell";
import { GodownForm } from "@/components/godown-form";
import {
  PlanStateBadge,
  ProgressBar,
  ShareButtons,
  TRACKER_REFRESH_MS,
} from "@/components/route-plan-parts";
import { RequirePermission } from "@/components/require-permission";
import { StatCard } from "@/components/stat-card";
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
import { dateLabel } from "@/lib/format";
import { routePlansApi } from "@/services/route-plan.service";

export const Route = createFileRoute("/_authenticated/route-plans/")({
  component: () => (
    <RequirePermission resource={RESOURCES.routePlans}>
      <RoutePlansPage />
    </RequirePermission>
  ),
});

function RoutePlansPage() {
  const { can } = usePermissions();
  const [editingGodown, setEditingGodown] = useState(false);
  const { data: plans = [], isLoading } = useQuery({
    queryKey: ["route_plans"],
    queryFn: () => routePlansApi.list(),
    refetchInterval: TRACKER_REFRESH_MS,
  });
  const { data: godown } = useQuery({ queryKey: ["route_godown"], queryFn: routePlansApi.godown });

  const open = plans.filter(
    (p) => p.status === "Active" && !p.expired && p.progress.state !== "Completed",
  );
  const deliveredTotal = open.reduce((a, p) => a + p.progress.delivered, 0);
  const stopsTotal = open.reduce((a, p) => a + p.progress.total, 0);

  return (
    <>
      <PageHeader
        title="Delivery routes"
        description="Optimized routes shared with drivers, and live delivery progress. Generate one from the Delivery sheet."
        actions={
          <Button asChild>
            <Link to="/delivery-sheet">
              <RouteIcon className="size-4" /> Open delivery sheet
            </Link>
          </Button>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Routes on the road" value={String(open.length)} tone="accent" />
        <StatCard
          label="Delivered (active routes)"
          value={`${deliveredTotal} / ${stopsTotal}`}
          tone="positive"
        />
        <StatCard label="Pending (active routes)" value={String(stopsTotal - deliveredTotal)} />
      </div>

      <section className="surface-card mb-6 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Warehouse className="size-5 text-muted-foreground" />
            <div>
              <p className="text-sm font-medium">Godown (route start)</p>
              <p className="text-sm text-muted-foreground">
                {godown
                  ? `${godown.name} · ${godown.latitude.toFixed(5)}, ${godown.longitude.toFixed(5)}`
                  : "Not set yet — set it before generating a route."}
              </p>
            </div>
          </div>
          {can(RESOURCES.routePlans, "update") && (
            <Button variant="outline" size="sm" onClick={() => setEditingGodown((v) => !v)}>
              {editingGodown ? "Close" : godown ? "Change location" : "Set location"}
            </Button>
          )}
        </div>
        {editingGodown && (
          <div className="mt-4 border-t pt-4">
            <GodownForm initial={godown ?? null} onSaved={() => setEditingGodown(false)} />
          </div>
        )}
      </section>

      <div className="surface-card overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Route</TableHead>
              <TableHead>Delivery date</TableHead>
              <TableHead>Driver</TableHead>
              <TableHead className="text-right">Stops</TableHead>
              <TableHead className="text-right">km</TableHead>
              <TableHead>Progress</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Share</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  Loading routes…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && plans.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-12 text-center text-muted-foreground">
                  No routes yet. Tick the shops on the Delivery sheet and choose “Generate optimized
                  route plan”.
                </TableCell>
              </TableRow>
            )}
            {plans.map((plan) => (
              <TableRow key={plan.id}>
                <TableCell className="font-medium">
                  <Link
                    to="/route-plans/$planId"
                    params={{ planId: plan.id }}
                    className="hover:underline"
                  >
                    {plan.name}
                  </Link>
                </TableCell>
                <TableCell>{dateLabel(plan.plan_date)}</TableCell>
                <TableCell>{plan.driver_name ?? "—"}</TableCell>
                <TableCell className="num text-right">{plan.stops.length}</TableCell>
                <TableCell className="num text-right">{plan.total_distance_km}</TableCell>
                <TableCell>
                  <ProgressBar plan={plan} />
                </TableCell>
                <TableCell>
                  <PlanStateBadge plan={plan} />
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end">
                    <ShareButtons plan={plan} compact />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}
