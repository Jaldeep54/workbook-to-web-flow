/**
 * Delivery route optimizer — pure functions, no I/O.
 *
 * The problem: leave the godown, visit every stop once, in the order that
 * minimises distance (an open path — the vehicle need not come back).
 *
 *  - up to EXACT_LIMIT stops: Held–Karp dynamic programming, which is exact
 *    (12 stops ≈ 590k steps, well under a millisecond-scale budget);
 *  - above that: nearest-neighbour seed improved by 2-opt and or-opt until no
 *    move helps. Not provably optimal, but within a few percent in practice
 *    for the 15–40 stops a day involves.
 *
 * Distances are great-circle (haversine) kilometres. They rank routes well
 * but are not road distances; the driver's map draws the real road route.
 */
export type Coordinate = { latitude: number; longitude: number };

const EARTH_RADIUS_KM = 6371.0088;
const EXACT_LIMIT = 12;

export function haversineKm(a: Coordinate, b: Coordinate): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Total length of start → stops[order[0]] → stops[order[1]] → … */
export function pathLengthKm(start: Coordinate, stops: Coordinate[], order: number[]): number {
  let total = 0;
  let previous = start;
  for (const index of order) {
    total += haversineKm(previous, stops[index]);
    previous = stops[index];
  }
  return total;
}

/**
 * Returns the visiting order as indexes into `stops`.
 * Deterministic: ties resolve towards the lower index.
 */
export function optimizeRoute(start: Coordinate, stops: Coordinate[]): number[] {
  const n = stops.length;
  if (n <= 1) return stops.map((_, i) => i);
  return n <= EXACT_LIMIT ? solveExact(start, stops) : solveHeuristic(start, stops);
}

function solveExact(start: Coordinate, stops: Coordinate[]): number[] {
  const n = stops.length;
  const d = stops.map((a) => stops.map((b) => haversineKm(a, b)));
  const fromStart = stops.map((s) => haversineKm(start, s));

  const full = 1 << n;
  // cost[mask][last]: shortest path from the godown visiting `mask`, ending at `last`.
  const cost = Array.from({ length: full }, () => new Float64Array(n).fill(Infinity));
  const parent = Array.from({ length: full }, () => new Int8Array(n).fill(-1));

  for (let i = 0; i < n; i++) cost[1 << i][i] = fromStart[i];

  for (let mask = 1; mask < full; mask++) {
    for (let last = 0; last < n; last++) {
      const current = cost[mask][last];
      if (!(mask & (1 << last)) || current === Infinity) continue;
      for (let next = 0; next < n; next++) {
        if (mask & (1 << next)) continue;
        const nextMask = mask | (1 << next);
        const candidate = current + d[last][next];
        if (candidate < cost[nextMask][next] - 1e-12) {
          cost[nextMask][next] = candidate;
          parent[nextMask][next] = last;
        }
      }
    }
  }

  let last = 0;
  for (let i = 1; i < n; i++) if (cost[full - 1][i] < cost[full - 1][last] - 1e-12) last = i;

  const order: number[] = [];
  let mask = full - 1;
  while (last !== -1) {
    order.push(last);
    const previous = parent[mask][last];
    mask &= ~(1 << last);
    last = previous;
  }
  return order.reverse();
}

function solveHeuristic(start: Coordinate, stops: Coordinate[]): number[] {
  const n = stops.length;

  // Nearest-neighbour seed.
  const remaining = new Set(stops.map((_, i) => i));
  const order: number[] = [];
  let here: Coordinate = start;
  while (remaining.size) {
    let best = -1;
    let bestDistance = Infinity;
    for (const i of remaining) {
      const distance = haversineKm(here, stops[i]);
      if (distance < bestDistance - 1e-12) {
        best = i;
        bestDistance = distance;
      }
    }
    order.push(best);
    remaining.delete(best);
    here = stops[best];
  }

  const point = (position: number): Coordinate => (position < 0 ? start : stops[order[position]]);
  const MAX_PASSES = 200;

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let improved = false;

    // 2-opt: reverse the segment order[i..j] when that shortens the path.
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const before = haversineKm(point(i - 1), point(i));
        const after = haversineKm(point(i - 1), point(j));
        // The open end has no edge after position n-1.
        const tailBefore = j + 1 < n ? haversineKm(point(j), point(j + 1)) : 0;
        const tailAfter = j + 1 < n ? haversineKm(point(i), point(j + 1)) : 0;
        if (after + tailAfter < before + tailBefore - 1e-9) {
          reverse(order, i, j);
          improved = true;
        }
      }
    }

    // or-opt: move one stop to a better position.
    for (let from = 0; from < n; from++) {
      const stop = order[from];
      const rest = order.filter((_, position) => position !== from);
      const currentLength = pathLengthKm(start, stops, order);
      let bestPosition = from;
      let bestLength = currentLength;
      for (let to = 0; to <= rest.length; to++) {
        if (to === from) continue;
        const candidate = [...rest.slice(0, to), stop, ...rest.slice(to)];
        const length = pathLengthKm(start, stops, candidate);
        if (length < bestLength - 1e-9) {
          bestLength = length;
          bestPosition = to;
        }
      }
      if (bestPosition !== from) {
        order.splice(from, 1);
        order.splice(bestPosition, 0, stop);
        improved = true;
      }
    }

    if (!improved) break;
  }

  return order;
}

function reverse(array: number[], from: number, to: number) {
  for (let i = from, j = to; i < j; i++, j--) [array[i], array[j]] = [array[j], array[i]];
}
