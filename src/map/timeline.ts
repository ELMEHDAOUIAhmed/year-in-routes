import { geoDistance, geoInterpolate } from 'd3-geo';
import { interpolateZoom } from 'd3-interpolate';
import type { Film } from './build';
import type { Item, View } from './plan';
import { groupOf, type Group } from './sports';

const ramp = (t: number, a: number, b: number) => Math.min(1, Math.max(0, (t - a) / (b - a)));
const smooth = (x: number) => x * x * (3 - 2 * x);

export interface Leg { from: number; to: number; a: View; b: View; at: (f: number) => View }
export interface Stay { from: number; to: number; stop: number }
export interface Timeline {
  duration: number;
  legs: Leg[];
  stays: Stay[];
  /** When each activity starts and finishes drawing */
  spans: Map<Item, [number, number]>;
  highlight: [number, number] | null;
  /** From when each group has the map to itself; empty when all are shown together */
  turns: { at: number; group: Group | null }[];
  finale: number;
  /** How much slower than the original the highlight plays */
  pace: number;
}

function leg(from: number, to: number, a: View, b: View): Leg {
  const path = geoInterpolate([a.lon, a.lat], [b.lon, b.lat]);
  const far = geoDistance([a.lon, a.lat], [b.lon, b.lat]);
  // Pulls out, travels and closes in along one smooth curve (van Wijk's zoom)
  const zoom = interpolateZoom([0, 0, a.width], [far, 0, b.width]);
  return {
    from, to, a, b,
    at: (f) => {
      const [x, , width] = zoom(smooth(f));
      const [lon, lat] = far > 1e-9 ? path(Math.min(1, x / far)) : [b.lon, b.lat];
      return { lon, lat, width };
    },
  };
}

/** Seconds each stop gets at the original speed. */
function stayLengths({ stops }: Film['plan']): number[] {
  const last = stops[stops.length - 1];
  return stops.map((s) => {
    const n = s.items.length;
    return s.place === last.place ? Math.min(4.2, 1.6 + 0.5 * Math.log2(1 + n)) : Math.min(2, 0.95 + 0.25 * Math.log2(n));
  });
}

/**
 * Lays out the film. With a `target` length the flights and the highlight slow
 * down a little and the places get the rest, the shortest gaining the most.
 */
export function schedule(film: Film, target = 0): Timeline {
  const natural = arrange(film, 1, stayLengths(film.plan));
  if (target <= natural.duration) return natural;
  const pace = Math.min(1.7, Math.sqrt(target / natural.duration));
  const lengths = stayLengths(film.plan);
  if (!lengths.length) return { ...arrange(film, pace, []), duration: target };
  const slowed = arrange(film, pace, lengths).duration;
  const extra = Math.max(0, target - slowed);
  const share = lengths.map(Math.sqrt);
  const sum = share.reduce((a, b) => a + b, 0);
  return { ...arrange(film, pace, lengths.map((l, i) => l + (extra * share[i]) / sum)), duration: target };
}

function arrange(film: Film, pace: number, lengths: number[]): Timeline {
  const { plan } = film;
  const legs: Leg[] = [], stays: Stay[] = [];
  const spans = new Map<Item, [number, number]>();
  const first = plan.stops[0]?.view ?? film.finale;
  let here: View = { lon: first.lon - 28, lat: first.lat * 0.55, width: 2.06 };
  let t = 0.4;
  const turns: Timeline['turns'] = [];

  plan.stops.forEach((stop, i) => {
    const samePlace = i > 0 && plan.stops[i - 1].place === stop.place;
    const fly = (i === 0 ? 1.3 : samePlace ? 0.8 : 1.05) * pace;
    if (plan.separate) turns.push({ at: t, group: stop.group });
    legs.push(leg(t, t + fly, here, stop.view));
    t += fly;
    const n = stop.items.length;
    const length = lengths[i];
    // A pause at the end of longer stops, to take in the finished map
    const from = t - 0.15, until = t + length - Math.max(0.3, (pace - 1) * 1.6);
    const each = Math.min(0.95 * pace ** 2, Math.max(0.45, (until - from) * (n === 1 && pace > 1 ? 0.85 : 0.45)));
    stop.items.forEach((item, k) => {
      const at = from + (n > 1 ? k / (n - 1) : 0) * (until - from - each);
      spans.set(item, [at, at + each]);
    });
    stays.push({ from: t, to: t + length, stop: i });
    t += length;
    here = stop.view;
  });

  const { loose } = plan;
  loose.forEach((item, i) => {
    const at = t + (loose.length > 1 ? i / (loose.length - 1) : 0) * 2;
    spans.set(item, [at, at + 0.6]);
  });
  if (loose.length) t += 2.8;

  let highlight: Timeline['highlight'] = null;
  if (plan.highlight) {
    if (plan.separate) turns.push({ at: t, group: groupOf(plan.highlight.item.sport) });
    legs.push(leg(t, t + 0.95 * pace, here, plan.highlight.view));
    highlight = [t + 0.45 * pace, t + 3.5 * pace];
    here = plan.highlight.view;
    t += 3.5 * pace;
  }
  legs.push(leg(t, t + 1.2 * pace, here, film.finale));
  const finale = t + 0.5;
  if (plan.separate) turns.push({ at: t, group: null });
  return { duration: Math.round((t + 3 * pace) * 10) / 10, pace, legs, stays, spans, highlight, turns, finale };
}

/** How visible a group is: one leaves the map completely before the next appears. */
export function groupShown(line: Timeline, group: Group, t: number): number {
  let shown = line.turns.length && line.turns[0].group !== group ? 0 : 1;
  for (const turn of line.turns) {
    if (t < turn.at) break;
    shown = turn.group === group ? Math.max(shown, smooth(ramp(t, turn.at + 0.3, turn.at + 0.55))) : shown * (1 - smooth(ramp(t, turn.at, turn.at + 0.3)));
  }
  return shown;
}

export function cameraAt(line: Timeline, t: number): View {
  let current = line.legs[0].at(0);
  for (const l of line.legs) {
    if (t < l.from) break;
    current = l.at(ramp(t, l.from, l.to));
    // Never quite still: closes in a little while the routes draw
    const next = line.legs[line.legs.indexOf(l) + 1];
    if (next && t > l.to) current = { ...current, width: current.width * (1 - 0.05 * smooth(ramp(t, l.to, next.from))) };
    else if (!next && t > l.to) current = { ...current, width: current.width * (1 - 0.03 * ramp(t, l.to, line.duration)) };
  }
  // The next leg starts from the unzoomed view, so ease that small difference away
  const i = line.legs.findIndex((l) => t >= l.from && t < l.to);
  if (i > 0) current = { ...current, width: current.width * (1 - 0.05 * (1 - smooth(ramp(t, line.legs[i].from, line.legs[i].to)))) };
  return current;
}
