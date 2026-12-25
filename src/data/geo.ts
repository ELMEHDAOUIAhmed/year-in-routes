import type { LatLon } from './types';

const R = 6371008.8;
const rad = Math.PI / 180;
export const MAX_POINTS = 700;

export function haversine(a: LatLon, b: LatLon): number {
  const dLat = (b[0] - a[0]) * rad;
  const dLon = (b[1] - a[1]) * rad;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export const validPoint = (lat: number, lon: number) =>
  Number.isFinite(lat) &&
  Number.isFinite(lon) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lon) <= 180 &&
  !(lat === 0 && lon === 0);

/** Climb in metres, ignoring wobbles smaller than `threshold`. */
export function climb(elevations: number[], threshold = 3): number {
  let total = 0;
  let ref = elevations[0];
  for (const e of elevations) {
    if (e - ref >= threshold) {
      total += e - ref;
      ref = e;
    } else if (e < ref) ref = e;
  }
  return total;
}

/**
 * Drops stray fixes: points that leap far away and come straight back, and a
 * first or last fix far from the rest. Real gaps, such as a tunnel, stay.
 */
export function dropStrays(points: LatLon[]): LatLon[] {
  if (points.length < 10) return points;
  const steps = points.slice(1).map((p, i) => haversine(points[i], p)).sort((a, b) => a - b);
  const limit = Math.max(150, steps[steps.length >> 1] * 20);
  const near = (a: LatLon, b: LatLon) => haversine(a, b) <= limit;

  let first = 0;
  while (first < 5 && !near(points[first], points[first + 1])) first++;
  if (first === 5) first = 0;
  const kept = [points[first]];
  for (let i = first + 1; i < points.length; i++) {
    const last = kept[kept.length - 1];
    if (!near(last, points[i])) {
      const next = points.slice(i + 1, i + 9);
      if (!next.length || next.some((p) => near(last, p))) continue;
    }
    kept.push(points[i]);
  }
  return kept;
}

/**
 * Turns a GPS track into `count` evenly spaced points, centred on 0,0 and
 * scaled so the farthest point sits at distance 1. x is east, y is north.
 * Routes that go round and round (track laps) get up to three times as many
 * points, or their curves would turn into corners. Returns null when the track
 * never really goes anywhere.
 */
export function normalizeRoute(points: LatLon[], count: number): Float32Array | null {
  points = dropStrays(points);
  if (points.length < 2) return null;
  const [lat0, lon0] = points[0];
  const k = Math.cos(lat0 * rad);
  const xs: number[] = [0];
  const ys: number[] = [0];
  const along: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    let dLon = points[i][1] - lon0;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    const x = dLon * rad * R * k;
    const y = (points[i][0] - lat0) * rad * R;
    const step = Math.hypot(x - xs[xs.length - 1], y - ys[ys.length - 1]);
    if (step === 0) continue;
    xs.push(x);
    ys.push(y);
    along.push(along[along.length - 1] + step);
  }
  const total = along[along.length - 1];
  if (total < 50) return null;
  let w = 0, e = 0, s = 0, t = 0;
  for (let i = 0; i < xs.length; i++) {
    w = Math.min(w, xs[i]); e = Math.max(e, xs[i]);
    s = Math.min(s, ys[i]); t = Math.max(t, ys[i]);
  }
  count = Math.min(MAX_POINTS, Math.round(count * Math.min(3, Math.max(1, total / (Math.hypot(e - w, t - s) * 5)))));

  const out = new Float32Array(count * 2);
  let j = 0;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const d = (total * i) / (count - 1);
    while (j < along.length - 2 && along[j + 1] < d) j++;
    const f = Math.min(1, (d - along[j]) / (along[j + 1] - along[j]));
    const x = xs[j] + (xs[j + 1] - xs[j]) * f;
    const y = ys[j] + (ys[j + 1] - ys[j]) * f;
    out[i * 2] = x;
    out[i * 2 + 1] = y;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  let far = 0;
  for (let i = 0; i < count; i++) far = Math.max(far, Math.hypot(out[i * 2] - cx, out[i * 2 + 1] - cy));
  if (far < 5) return null;
  for (let i = 0; i < count; i++) {
    out[i * 2] = (out[i * 2] - cx) / far;
    out[i * 2 + 1] = (out[i * 2 + 1] - cy) / far;
  }
  return out;
}
