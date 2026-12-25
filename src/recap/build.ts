import { MAX_POINTS, normalizeRoute } from '../data/geo';
import type { Activity } from '../data/types';

export interface Run {
  month: number; // 0-11
  distance: number;
  movingTime: number;
  elevation: number;
  /** Evenly spaced x,y pairs inside a unit circle, or null when there is no GPS. */
  route: Float32Array | null;
  /** Centre of this route's patch on the globe, with its local east and north axes. */
  globe: { c: Vec3; e: Vec3; n: Vec3; spread: number };
}

export type Vec3 = [number, number, number];

export interface Recap {
  year: number;
  runs: Run[];
  hero: number; // index of the longest run with a route, or -1
  heroLabel: string;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export { MONTHS };

function patch(x: number, y: number, z: number, spread: number): Run['globe'] {
  const flat = Math.hypot(x, z) || 1e-6;
  const e: Vec3 = [z / flat, 0, -x / flat];
  const n: Vec3 = [y * e[2] - z * e[1], z * e[0] - x * e[2], x * e[1] - y * e[0]];
  return { c: [x, y, z], e, n, spread };
}

/** Loads the GPS files for the chosen activities and lays them out. */
export async function buildRecap(
  year: number,
  activities: Activity[],
  onProgress: (done: number, total: number) => void = () => {},
  cancelled: () => boolean = () => false,
): Promise<{ recap: Recap; unreadable: number } | null> {
  const total = activities.length;
  const points = Math.round(Math.min(180, Math.max(60, 45000 / Math.max(1, total))));
  const longest = activities.reduce((best, a, i) => (a.loadTrack && (best < 0 || a.distance > activities[best].distance) ? i : best), -1);
  const spread = Math.min(0.9, Math.max(0.36, 5.4 / Math.sqrt(Math.max(1, total))));
  // A step that shares no factor with the total visits every spot once, so
  // neighbouring days land far apart on the globe.
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  let step = Math.max(1, Math.round(total * 0.382));
  while (gcd(step, total) > 1) step++;

  const runs: Run[] = [];
  let unreadable = 0;
  for (let i = 0; i < total; i++) {
    const a = activities[i];
    if (i % 8 === 0) {
      onProgress(i, total);
      await new Promise((r) => setTimeout(r));
      if (cancelled()) return null;
    }
    let route: Float32Array | null = null;
    if (a.loadTrack) {
      try {
        route = normalizeRoute((await a.loadTrack()).points, i === longest ? MAX_POINTS : points);
      } catch { unreadable++; }
    }
    const spot = (i * step) % total;
    const y = 1 - (2 * (spot + 0.5)) / total;
    const ring = Math.sqrt(1 - y * y);
    const lon = spot * 2.399963;
    runs.push({
      month: a.date.getMonth(), distance: a.distance, movingTime: a.movingTime, elevation: a.elevation, route,
      globe: patch(Math.sin(lon) * ring, y, Math.cos(lon) * ring, spread),
    });
  }
  if (cancelled()) return null;

  const hero = runs.reduce((best, r, i) => (r.route && (best < 0 || r.distance > runs[best].distance) ? i : best), -1);
  let heroLabel = '';
  if (hero >= 0) {
    runs[hero].globe = patch(0, 0.08, Math.sqrt(1 - 0.0064), 0.8);
    const d = activities[hero].date;
    heroLabel = `${MONTHS[d.getMonth()]} ${d.getDate()}, ${(runs[hero].distance / 1000).toFixed(1)} KM`;
  }
  return { recap: { year, runs, hero, heroLabel }, unreadable };
}
