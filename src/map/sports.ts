import type { RGB } from '../recap/base';

export type Sport = 'run' | 'bike' | 'swim' | 'walk' | 'other';

export const SPORTS: Record<Sport, { label: string; color: RGB }> = {
  run: { label: 'RUN', color: [252, 84, 20] },
  bike: { label: 'BIKE', color: [52, 199, 104] },
  swim: { label: 'SWIM', color: [64, 142, 255] },
  walk: { label: 'WALK/HIKE', color: [240, 200, 90] },
  other: { label: 'OTHER', color: [140, 140, 146] },
};

/** Runs and walks may share the map; rides are kept apart from them when asked. */
export type Group = 'foot' | 'bike';
export const groupOf = (s: Sport): Group => (s === 'bike' ? 'bike' : 'foot');

export function sportOf(type: string): Sport {
  if (/run/i.test(type)) return 'run';
  if (/ride|bike|cycl|velo/i.test(type)) return 'bike';
  if (/swim/i.test(type)) return 'swim';
  if (/walk|hik/i.test(type)) return 'walk';
  return 'other';
}
