import { dropStrays, haversine } from '../data/geo';
import type { Activity, LatLon } from '../data/types';
import { groupOf, sportOf, type Group, type Sport } from './sports';

const RAD = Math.PI / 180;
const EARTH = 6371008.8;
const PLACE_KM = 25; // activities starting within this distance share a place
const MAX_STOPS = 6; // besides home

/** What the round window looks at: a centre, and the width it shows in radians of the globe. */
export interface View { lon: number; lat: number; width: number }

export interface Item {
  date: Date;
  day: number; // 0-based day of the year
  name: string;
  type: string;
  sport: Sport;
  distance: number;
  movingTime: number;
  elevation: number;
  /** lat, lon pairs in radians, evenly spaced along the route */
  points: Float64Array | null;
}

export interface Stop {
  items: Item[];
  view: View;
  routes: number;
  distance: number;
  /** Stops with the same number are parts of one place */
  place: number;
  /** What this stop shows, when runs and rides are kept apart */
  group: Group | null;
  name: string; // filled in from the map
  country: string;
}

export interface YearPlan {
  year: number;
  days: number;
  stops: Stop[]; // in the order of travel, home last
  /** Activities of a year without a single route, which still count */
  loose: Item[];
  highlight: { item: Item; view: View } | null;
  previous: number; // metres in the year before, 0 if unknown
  activeDays: number;
  /** Runs and rides are never on the map together */
  separate: boolean;
}

function thin(points: LatLon[], count: number): Float64Array | null {
  points = dropStrays(points);
  if (points.length < 2) return null;
  const along = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + haversine(points[i - 1], points[i]));
  const total = along[along.length - 1];
  if (total < 50) return null;
  const n = Math.max(2, Math.min(count, points.length));
  const out = new Float64Array(n * 2);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const d = (total * i) / (n - 1);
    while (j < along.length - 2 && along[j + 1] < d) j++;
    const f = Math.min(1, (d - along[j]) / (along[j + 1] - along[j] || 1));
    out[i * 2] = (points[j][0] + (points[j + 1][0] - points[j][0]) * f) * RAD;
    out[i * 2 + 1] = (points[j][1] + (points[j + 1][1] - points[j][1]) * f) * RAD;
  }
  return out;
}

/** Frames the routes, leaving out the farthest `trim` share so one long ride does not shrink the rest. */
export function frame(routes: Float64Array[], trim: number): View {
  const lats: number[] = [], lons: number[] = [];
  for (const r of routes) {
    // The same number of samples from each route, or the longest would decide alone
    for (let i = 0; i < 40; i++) {
      const k = Math.round((i / 39) * (r.length / 2 - 1)) * 2;
      lats.push(r[k]);
      lons.push(r[k + 1]);
    }
  }
  const span = (v: number[]) => {
    v.sort((a, b) => a - b);
    const cut = Math.floor(v.length * trim);
    return [v[cut], v[v.length - 1 - cut]];
  };
  const [s, n] = span(lats);
  const [w, e] = span(lons);
  const lat = (s + n) / 2;
  const size = Math.hypot(n - s, (e - w) * Math.cos(lat));
  return { lat: lat / RAD, lon: (w + e) / 2 / RAD, width: Math.max(size * 1.18, 1600 / EARTH) };
}

/** One stop for each place, whether or not it is shown in parts. */
export const placesOf = ({ stops }: YearPlan) => stops.filter((s, i) => stops.findIndex((o) => o.place === s.place) === i);

const PLAIN_NAME = /^(early )?(morning|lunch|midday|afternoon|evening|night)\b/i;

export const titleOf = (item: Item) => (!item.name || PLAIN_NAME.test(item.name) ? `${item.type.replace(/([a-z])([A-Z])/g, '$1 $2')} of the year` : item.name);

/** Rough effort, so that a long ride and a mountain run can be compared. */
export const effort = (a: { distance: number; elevation: number; type: string }) =>
  (a.distance / 1000 + a.elevation / 100) / (sportOf(a.type) === 'bike' ? 3.5 : 1);

const dayOf = (d: Date) => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 864e5);

export async function planYear(
  year: number, activities: Activity[], previous: number, highlightId: string,
  onProgress: (f: number) => void, cancelled: () => boolean, separate = false,
): Promise<{ plan: YearPlan; unreadable: number } | null> {
  const items: Item[] = [];
  const best = activities.find((a) => a.id === highlightId && a.loadTrack)
    ?? activities.filter((a) => a.loadTrack).sort((a, b) => effort(b) - effort(a))[0];
  let highlight: YearPlan['highlight'] = null;
  let unreadable = 0;
  const detail = Math.round(Math.min(320, Math.max(90, 60000 / Math.max(1, activities.length))));

  for (const [i, a] of activities.entries()) {
    if (i % 6 === 0) {
      onProgress(i / activities.length);
      await new Promise((r) => setTimeout(r));
      if (cancelled()) return null;
    }
    let raw: LatLon[] = [];
    if (a.loadTrack) {
      try { raw = (await a.loadTrack()).points; } catch { unreadable++; }
    }
    const item: Item = {
      date: a.date, day: dayOf(a.date), name: a.name, type: a.type, sport: sportOf(a.type),
      distance: a.distance, movingTime: a.movingTime, elevation: a.elevation, points: thin(raw, detail),
    };
    items.push(item);
    if (a === best && item.points) {
      const fine = { ...item, points: thin(raw, 900) };
      highlight = { item: fine, view: frame([fine.points!], 0) };
    }
  }

  // Group by where activities start
  const groups: { lat: number; lon: number; n: number; items: Item[] }[] = [];
  const deg = (p: Float64Array): LatLon => [p[0] / RAD, p[1] / RAD];
  for (const item of items) {
    if (!item.points) continue;
    const at = deg(item.points);
    const near = groups
      .map((g) => ({ g, d: haversine([g.lat, g.lon], at) }))
      .sort((a, b) => a.d - b.d)[0];
    if (near && near.d < PLACE_KM * 1000) {
      const g = near.g;
      g.lat += (at[0] - g.lat) / (g.n + 1);
      g.lon += (at[1] - g.lon) / (g.n + 1);
      g.n++;
      g.items.push(item);
    } else groups.push({ lat: at[0], lon: at[1], n: 1, items: [item] });
  }
  groups.sort((a, b) => b.n - a.n);
  const km = (g: { items: Item[] }) => g.items.reduce((s, x) => s + x.distance, 0);
  const home = groups.shift();
  const stops = groups.sort((a, b) => km(b) - km(a)).slice(0, MAX_STOPS).sort((a, b) => +a.items[0].date - +b.items[0].date);
  if (home) stops.push(home);

  // Everything else (gym, treadmill, minor places) joins the stop closest in time, or home
  const placed = new Set(stops.flatMap((s) => s.items));
  const anchors = stops.flatMap((s) => s.items.map((x) => ({ s, at: +x.date })));
  for (const item of items) {
    if (placed.has(item) || !home) continue;
    let to = home, gap = item.points ? 0 : 3 * 864e5;
    for (const a of anchors) {
      const d = Math.abs(a.at - +item.date);
      if (d < gap) { gap = d; to = a.s; }
    }
    to.items.push(item);
  }

  return {
    unreadable,
    plan: {
      year,
      days: dayOf(new Date(year, 11, 31)) + 1,
      separate,
      stops: stops.flatMap((s, place): { items: Item[]; place: number; group: Group | null }[] => {
        const kinds = new Set(s.items.filter((x) => x.points && placed.has(x)).map((x) => groupOf(x.sport)));
        if (!separate) return [{ items: s.items, place, group: null }];
        if (kinds.size < 2) return [{ items: s.items, place, group: [...kinds][0] }];
        // Rides come second, so the camera can pull back for them. Gym days stay with the runs.
        const rides = s.items.filter((x) => groupOf(x.sport) === 'bike');
        const rest = s.items.filter((x) => groupOf(x.sport) === 'foot');
        return [{ items: rest, place, group: 'foot' as const }, { items: rides, place, group: 'bike' as const }];
      }).map((s) => {
        const own = s.items.filter((x) => x.points && placed.has(x));
        const routes = own.map((x) => x.points!);
        return {
          place: s.place, group: s.group,
          items: s.items.sort((a, b) => +a.date - +b.date),
          routes: routes.length, distance: own.reduce((t, x) => t + x.distance, 0),
          view: frame(routes, routes.length > 8 ? 0.06 : 0), name: '', country: '',
        };
      }),
      loose: home ? [] : items,
      highlight, previous,
      activeDays: new Set(items.map((x) => x.day)).size,
    },
  };
}
