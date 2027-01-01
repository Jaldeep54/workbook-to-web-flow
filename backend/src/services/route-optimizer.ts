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
 * By default distances are great-circle (haversine) kilometres. Callers that
 * have real road distances (see road-distance.service.ts) pass them as a
 * `DistanceMatrix`, and the optimizer then ranks routes by road length instead.
 */
export type Coordinate = { latitude: number; longitude: number };

/** Road (or any) distances in km: `fromStart[i]` and `between[i][j]` (row = from). */
export type DistanceMatrix = { fromStart: number[]; between: number[][] };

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

/** Straight-line matrix, used when no road distances are available. */
export function haversineMatrix(start: Coordinate, stops: Coordinate[]): DistanceMatrix {
  return {
    fromStart: stops.map((s) => haversineKm(start, s)),
    between: stops.map((a) => stops.map((b) => haversineKm(a, b))),
  };
}

/** Total length of start → stops[order[0]] → … measured on `matrix`. */
export function matrixPathKm(matrix: DistanceMatrix, order: number[]): number {
  let total = 0;
  let previous = -1;
  for (const index of order) {
    total += previous === -1 ? matrix.fromStart[index] : matrix.between[previous][index];
    previous = index;
  }
  return total;
}

/**
 * Returns the visiting order as indexes into `stops`.
 * Deterministic: ties resolve towards the lower index.
 */
export function optimizeRoute(
  start: Coordinate,
  stops: Coordinate[],
  matrix: DistanceMatrix = haversineMatrix(start, stops),
): number[] {
  const n = stops.length;
  if (n <= 1) return stops.map((_, i) => i);
  return n <= EXACT_LIMIT ? solveExact(n, matrix) : solveHeuristic(n, matrix);
}

function solveExact(n: number, matrix: DistanceMatrix): number[] {
  const d = matrix.between;
  const fromStart = matrix.fromStart;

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

function solveHeuristic(n: number, matrix: DistanceMatrix): number[] {
  const { fromStart, between } = matrix;

  // Nearest-neighbour seed.
  const remaining = new Set(Array.from({ length: n }, (_, i) => i));
  const order: number[] = [];
  let here = -1;
  while (remaining.size) {
    let best = -1;
    let bestDistance = Infinity;
    for (const i of remaining) {
      const distance = here === -1 ? fromStart[i] : between[here][i];
      if (distance < bestDistance - 1e-12) {
        best = i;
        bestDistance = distance;
      }
    }
    order.push(best);
    remaining.delete(best);
    here = best;
  }

  // Position -1 is the godown. Reversing a segment is only exact on symmetric
  // distances, so the 2-opt test uses the two-way average (one-way streets make
  // road distances slightly asymmetric); or-opt measures true path length.
  const node = (position: number) => (position < 0 ? -1 : order[position]);
  const edge = (a: number, b: number) =>
    a === -1 ? fromStart[b] : (between[a][b] + between[b][a]) / 2;
  const MAX_PASSES = 200;

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let improved = false;

    // 2-opt: reverse the segment order[i..j] when that shortens the path.
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const before = edge(node(i - 1), node(i));
        const after = edge(node(i - 1), node(j));
        // The open end has no edge after position n-1.
        const tailBefore = j + 1 < n ? edge(node(j), node(j + 1)) : 0;
        const tailAfter = j + 1 < n ? edge(node(i), node(j + 1)) : 0;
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
      const currentLength = matrixPathKm(matrix, order);
      let bestPosition = from;
      let bestLength = currentLength;
      for (let to = 0; to <= rest.length; to++) {
        if (to === from) continue;
        const candidate = [...rest.slice(0, to), stop, ...rest.slice(to)];
        const length = matrixPathKm(matrix, candidate);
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
