import { describe, expect, it } from 'vitest';
import type { Activity, LatLon } from '../src/data/types';
import { placesOf, planYear, titleOf } from '../src/map/plan';
import { groupShown, schedule } from '../src/map/timeline';

const act = (id: string, day: number, at: LatLon | null, type = 'Run', km = 8, name = 'Morning Run'): Activity => ({
  id, name, type, date: new Date(2026, 0, day, 9), distance: km * 1000, movingTime: 3000, elevation: 50,
  loadTrack: at && (async () => ({
    points: Array.from({ length: 30 }, (_, i): LatLon => [at[0] + i * 0.001, at[1]]),
    start: null, sport: null, distance: 0, movingTime: 0, elevation: 0,
  })),
});
const plan = async (list: Activity[]) => (await planYear(2026, list, 0, '', () => {}, () => false))!.plan;

const year = [
  act('1', 2, [38.7, -9.1]), act('2', 5, [38.75, -9.15]), act('3', 9, [48.85, 2.35], 'Ride', 40),
  act('4', 10, null, 'WeightTraining', 0), act('5', 20, [38.7, -9.11]), act('6', 60, null, 'WeightTraining', 0),
];

describe('map film', () => {
  it('groups activities into places with home last, and loses none', async () => {
    const p = await plan(year);
    expect(p.stops.map((s) => s.routes)).toEqual([1, 3]);
    expect(p.stops.flatMap((s) => s.items)).toHaveLength(6);
    expect(p.stops[0].items.map((x) => x.type)).toEqual(['Ride', 'WeightTraining']); // gym day during the trip
    expect(p.stops[1].view.lat).toBeCloseTo(38.74, 1);
    expect(p.activeDays).toBe(6);
  });
  it('draws every activity before the highlight', async () => {
    const p = await plan(year);
    const line = schedule({ plan: p, finale: { lon: 0, lat: 0, width: 2 } } as never);
    expect(line.spans.size).toBe(6);
    for (const [, [from, to]] of line.spans) {
      expect(to).toBeGreaterThan(from);
      expect(to).toBeLessThan(line.highlight![0]);
    }
    expect(line.duration).toBeGreaterThan(line.finale);
  });
  it('keeps runs and rides apart only when asked', async () => {
    const list = [...year, act('7', 70, [38.71, -9.12], 'Ride', 30), act('8', 80, [38.71, -9.12], 'Walk', 3)];
    expect((await plan(list)).stops.map((s) => s.place)).toEqual([0, 1]);

    const p = (await planYear(2026, list, 0, '', () => {}, () => false, true))!.plan;
    expect(p.stops.map((s) => [s.place, s.group, s.routes])).toEqual([[0, 'bike', 1], [1, 'foot', 4], [1, 'bike', 1]]);
    expect(placesOf(p)).toHaveLength(2);
    expect(p.stops.flatMap((s) => s.items)).toHaveLength(8);
    const line = schedule({ plan: p, finale: { lon: 0, lat: 0, width: 2 } } as never);
    for (let t = 0; t < line.duration; t += 0.02) {
      expect(Math.min(groupShown(line, 'foot', t), groupShown(line, 'bike', t))).toBe(0);
    }
    for (const stay of line.stays) expect(groupShown(line, p.stops[stay.stop].group!, stay.from + 0.1)).toBe(1);
  });
  it('stretches to the length asked for, giving small places the most', async () => {
    const film = { plan: await plan(year), finale: { lon: 0, lat: 0, width: 2 } } as never;
    const short = schedule(film), long = schedule(film, 60);
    expect(long.duration).toBe(60);
    const grown = long.stays.map((s, i) => (s.to - s.from) / (short.stays[i].to - short.stays[i].from));
    expect(grown[0]).toBeGreaterThan(grown[1]);
    expect(grown[1]).toBeGreaterThan(2);
    expect(long.finale).toBeLessThan(57);
    expect(Math.max(...[...long.spans.values()].map((s) => s[1]))).toBeLessThan(long.highlight![0]);
    expect(schedule(film, 5).duration).toBe(short.duration);
  });
  it('copes with a year without any routes', async () => {
    const p = await plan([act('1', 3, null)]);
    expect(p.stops).toEqual([]);
    expect(p.loose).toHaveLength(1);
    expect(p.highlight).toBeNull();
  });
  it('replaces automatic names in the highlight', async () => {
    const p = await plan(year);
    expect(titleOf(p.stops[1].items[0])).toBe('Run of the year');
    expect(titleOf({ ...p.stops[1].items[0], name: 'Ridge Trail Race' })).toBe('Ridge Trail Race');
  });
});
