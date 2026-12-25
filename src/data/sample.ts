import { seeded } from '../random';
import routes from './sample-routes.json';
import type { Activity, LatLon } from './types';

interface SampleRoute { day: number; type: string; name: string; m: number; s: number; up: number; path: number[] }

function unpack(path: number[]): LatLon[] {
  const out: LatLon[] = [];
  let a = 0, o = 0;
  for (let i = 0; i < path.length; i += 2) {
    a += path[i];
    o += path[i + 1];
    out.push([a / 1e5, o / 1e5]);
  }
  return out;
}

/**
 * An invented athlete, shown until real data is loaded: a year of sport with a
 * quieter one before it. The routes are made by scripts/make-sample.mjs.
 */
export function sampleYears(year: number): Activity[] {
  const rand = seeded(3);
  const out: Activity[] = [];
  const all = routes as SampleRoute[];
  const add = (y: number, day: number, r: Omit<SampleRoute, 'day' | 'path'> & { path?: number[] }) => {
    const date = new Date(y, 0, day, 8);
    if (date.getFullYear() !== y) return;
    out.push({
      id: `sample-${y}-${out.length}`, name: r.name || `Morning ${r.type}`, type: r.type, date,
      distance: r.m, movingTime: r.s, elevation: r.up,
      loadTrack: r.path ? async () => ({
        points: unpack(r.path!), start: date, sport: r.type, distance: r.m, movingTime: r.s, elevation: r.up,
      }) : null,
    });
  };
  for (const r of all) if (r.type !== 'TrailRun' && rand() < 0.62) add(year - 1, Math.max(1, r.day - 2), r);
  for (const r of all) add(year, r.day, r);
  for (let day = 5; day < 356; day += 6 + Math.floor(rand() * 7)) add(year, day, { type: 'WeightTraining', name: '', m: 0, s: 2700, up: 0 });
  return out.sort((a, b) => +a.date - +b.date);
}
