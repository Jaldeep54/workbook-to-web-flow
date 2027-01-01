import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { haversineMatrix, type Coordinate, type DistanceMatrix } from "./route-optimizer.js";

/**
 * Real road distances and drive times between the godown and the stops, from
 * Google's Routes API (Compute Route Matrix). Used to rank routes by what the
 * driver will actually drive instead of the straight line.
 *
 * It never blocks route creation: with no key configured, or if Google errors,
 * times out or has no road between two points, the caller falls back to
 * straight-line distances and the plan is marked `distance_source: "straight"`.
 */
export type RoadMatrix = {
  distance: DistanceMatrix; // km
  /** Drive minutes, same shape. Cells Google couldn't route are estimated. */
  duration: { fromStart: number[]; between: number[][] };
  /** True when at least one cell had to be filled in from straight-line distance. */
  partial: boolean;
};

const ENDPOINT = "https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix";
/** Google's cap on origins × destinations per request (non-traffic-aware). */
const MAX_ELEMENTS = 625;
const TIMEOUT_MS = 12_000;
/** Average urban speed, for the minutes of a cell Google couldn't route. */
const FALLBACK_KMH = 25;

type MatrixElement = {
  originIndex?: number;
  destinationIndex?: number;
  distanceMeters?: number;
  duration?: string; // e.g. "754s"
  condition?: string;
  status?: { code?: number };
};

export const roadDistancesEnabled = () => Boolean(env.GOOGLE_MAPS_SERVER_KEY);

const waypoint = (c: Coordinate) => ({
  waypoint: { location: { latLng: { latitude: c.latitude, longitude: c.longitude } } },
});

async function fetchBlock(
  origins: Coordinate[],
  destinations: Coordinate[],
): Promise<MatrixElement[]> {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": env.GOOGLE_MAPS_SERVER_KEY!,
      "X-Goog-FieldMask": "originIndex,destinationIndex,distanceMeters,duration,condition,status",
    },
    body: JSON.stringify({
      origins: origins.map(waypoint),
      destinations: destinations.map(waypoint),
      travelMode: "DRIVE",
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Routes API ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
  return (await response.json()) as MatrixElement[];
}

/**
 * Returns the road matrix for [godown, ...stops], or null if it can't be had.
 */
export async function fetchRoadMatrix(
  start: Coordinate,
  stops: Coordinate[],
): Promise<RoadMatrix | null> {
  if (!roadDistancesEnabled() || stops.length === 0) return null;

  const points = [start, ...stops];
  const size = points.length;
  const km = Array.from({ length: size }, () => new Array<number>(size).fill(NaN));
  const minutes = Array.from({ length: size }, () => new Array<number>(size).fill(NaN));

  try {
    // Several requests when (stops+1)² would exceed Google's per-request cap.
    const rowsPerRequest = Math.max(1, Math.floor(MAX_ELEMENTS / size));
    for (let from = 0; from < size; from += rowsPerRequest) {
      const rows = points.slice(from, from + rowsPerRequest);
      const elements = await fetchBlock(rows, points);
      for (const e of elements) {
        if (e.originIndex == null || e.destinationIndex == null) continue;
        if (e.condition !== "ROUTE_EXISTS" || e.distanceMeters == null) continue;
        const row = from + e.originIndex;
        km[row][e.destinationIndex] = e.distanceMeters / 1000;
        minutes[row][e.destinationIndex] = e.duration ? parseFloat(e.duration) / 60 : NaN;
      }
    }
  } catch (error) {
    logger.warn("Road distances unavailable, using straight-line distances", String(error));
    return null;
  }

  // Fill any cell Google had no road for, so the optimizer always has a number.
  const straight = haversineMatrix(start, stops);
  const straightKm = (a: number, b: number) =>
    a === 0 ? straight.fromStart[b - 1] : straight.between[a - 1][b - 1];
  let partial = false;
  for (let a = 0; a < size; a++) {
    for (let b = 0; b < size; b++) {
      if (a === b) {
        km[a][b] = 0;
        minutes[a][b] = 0;
      } else if (!Number.isFinite(km[a][b])) {
        partial = true;
        km[a][b] = straightKm(a, b);
        minutes[a][b] = (km[a][b] / FALLBACK_KMH) * 60;
      } else if (!Number.isFinite(minutes[a][b])) {
        minutes[a][b] = (km[a][b] / FALLBACK_KMH) * 60;
      }
    }
  }

  const shrink = (m: number[][]) => ({
    fromStart: m[0].slice(1),
    between: m.slice(1).map((row) => row.slice(1)),
  });
  return { distance: shrink(km), duration: shrink(minutes), partial };
}
