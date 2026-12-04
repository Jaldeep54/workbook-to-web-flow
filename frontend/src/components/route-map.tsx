/**
 * Map for a delivery route: godown → numbered stops in delivery order, with the
 * road route drawn between them. Shared by the driver's page and the office
 * tracker. Loaded lazily so Google Maps only ever loads client-side.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { MapUnavailable } from "@/components/map-unavailable";
import {
  MAPS_LOAD_FAILED,
  loadCoreLibrary,
  loadMapsLibrary,
  loadMarkerLibrary,
  loadRoutesLibrary,
} from "@/lib/google-maps-loader";
import type { Godown, RouteStop } from "@/services/route-plan.service";

const COLORS = {
  godown: "#111827",
  delivered: "#16a34a",
  next: "#2563eb",
  pending: "#6b7280",
  cancelled: "#dc2626",
  route: "#2563eb",
};

/** Directions allows 25 points per request (origin + 23 waypoints + destination). */
const MAX_POINTS_PER_REQUEST = 25;

type Point = { lat: number; lng: number };

export default function RouteMapInner({
  godown,
  stops,
  nextStopId,
}: {
  godown: Godown;
  stops: RouteStop[];
  nextStopId: string | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const markersRef = useRef<google.maps.Marker[]>([]);
  const routeOverlaysRef = useRef<Array<{ setMap(map: google.maps.Map | null): void }>>([]);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // The road route depends only on where the stops are, never on which are
  // done — so polling for status changes must not trigger new Directions calls.
  const path = useMemo<Point[]>(
    () => [
      { lat: godown.latitude, lng: godown.longitude },
      ...stops.map((s) => ({ lat: s.latitude, lng: s.longitude })),
    ],
    [godown.latitude, godown.longitude, stops],
  );
  const pathKey = path.map((p) => `${p.lat},${p.lng}`).join("|");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await Promise.all([
          loadMapsLibrary(),
          loadMarkerLibrary(),
          loadCoreLibrary(),
          loadRoutesLibrary(),
        ]);
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : MAPS_LOAD_FAILED);
        return;
      }
      if (cancelled || !containerRef.current) return;
      mapRef.current = new google.maps.Map(containerRef.current, {
        center: path[0],
        zoom: 12,
        streetViewControl: false,
        mapTypeControl: false,
        fullscreenControl: true,
      });
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
    // The map is created once; positions are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Markers follow status changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;

    for (const marker of markersRef.current) marker.setMap(null);
    const make = (position: Point, text: string, color: string, title: string, z: number) =>
      new google.maps.Marker({
        map,
        position,
        title,
        zIndex: z,
        label: { text, color: "#ffffff", fontWeight: "700", fontSize: "12px" },
        icon: {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 14,
          fillColor: color,
          fillOpacity: 1,
          strokeColor: "#ffffff",
          strokeWeight: 2,
        },
      });

    markersRef.current = [
      make(path[0], "G", COLORS.godown, godown.name, 1),
      ...stops.map((stop) =>
        make(
          { lat: stop.latitude, lng: stop.longitude },
          stop.status === "Delivered" ? "✓" : String(stop.sequence),
          stop.status === "Delivered"
            ? COLORS.delivered
            : stop.status === "Cancelled"
              ? COLORS.cancelled
              : stop.id === nextStopId
                ? COLORS.next
                : COLORS.pending,
          `${stop.sequence}. ${stop.shop_name}`,
          stop.id === nextStopId ? 10 : 5,
        ),
      ),
    ];
    return () => {
      for (const marker of markersRef.current) marker.setMap(null);
      markersRef.current = [];
    };
  }, [ready, stops, nextStopId, path, godown.name]);

  // The road route, drawn once per set of stops.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    let cancelled = false;

    const bounds = new google.maps.LatLngBounds();
    for (const point of path) bounds.extend(point);
    map.fitBounds(bounds, 40);

    const clear = () => {
      for (const overlay of routeOverlaysRef.current) overlay.setMap(null);
      routeOverlaysRef.current = [];
    };
    clear();

    const straight = (points: Point[]) =>
      new google.maps.Polyline({
        map,
        path: points,
        strokeColor: COLORS.route,
        strokeOpacity: 0.7,
        strokeWeight: 4,
      });

    (async () => {
      const service = new google.maps.DirectionsService();
      for (let start = 0; start < path.length - 1; start += MAX_POINTS_PER_REQUEST - 1) {
        const chunk = path.slice(start, start + MAX_POINTS_PER_REQUEST);
        if (chunk.length < 2) break;
        try {
          const result = await service.route({
            origin: chunk[0],
            destination: chunk[chunk.length - 1],
            waypoints: chunk.slice(1, -1).map((location) => ({ location, stopover: true })),
            travelMode: google.maps.TravelMode.DRIVING,
            optimizeWaypoints: false, // the order is already optimized — keep it
          });
          if (cancelled) return;
          const renderer = new google.maps.DirectionsRenderer({
            map,
            directions: result,
            suppressMarkers: true,
            preserveViewport: true,
            polylineOptions: { strokeColor: COLORS.route, strokeOpacity: 0.85, strokeWeight: 5 },
          });
          routeOverlaysRef.current.push(renderer);
        } catch {
          // Directions API not enabled / no road route: fall back to straight
          // lines so the order is still visible.
          if (cancelled) return;
          routeOverlaysRef.current.push(straight(chunk));
        }
      }
    })();

    return () => {
      cancelled = true;
      clear();
    };
    // `pathKey` stands in for `path` so a re-render with equal coordinates is a no-op.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pathKey]);

  if (loadError) return <MapUnavailable reason={loadError} />;
  return <div ref={containerRef} className="size-full" />;
}
