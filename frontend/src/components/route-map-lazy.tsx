import { lazy, Suspense } from "react";

import { MapUnavailable, useMapsUnavailableReason } from "@/components/map-unavailable";
import type { Godown, RouteStop } from "@/services/route-plan.service";

const RouteMapInner = lazy(() => import("@/components/route-map"));

/** The route map, lazily loaded, with the usual "map unavailable" fallback. */
export function RouteMap(props: { godown: Godown; stops: RouteStop[]; nextStopId: string | null }) {
  const unavailable = useMapsUnavailableReason();
  if (unavailable) return <MapUnavailable reason={unavailable} />;
  return (
    <Suspense
      fallback={
        <div className="grid size-full place-items-center bg-muted/40 text-sm text-muted-foreground">
          Loading map…
        </div>
      }
    >
      <RouteMapInner {...props} />
    </Suspense>
  );
}
