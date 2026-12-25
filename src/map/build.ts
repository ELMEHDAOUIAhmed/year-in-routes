import { geoDistance } from 'd3-geo';
import type { Activity } from '../data/types';
import { countryAt, loadCountries, type Country } from './atlas';
import { placesOf, planYear, type View, type YearPlan } from './plan';
import { Photographer, type Picture } from './tiles';

/** Names too long for a label */
const SHORT: Record<string, string> = {
  'United States of America': 'USA', 'United Kingdom': 'UK', 'United Arab Emirates': 'UAE',
  'Dominican Rep.': 'Dominican Republic', 'Bosnia and Herz.': 'Bosnia',
};

export interface Profile { name: string; photo: ImageBitmap | null }

export interface Film {
  plan: YearPlan;
  countries: Country[];
  visited: Country[];
  pictures: Picture[]; // street map, wide ones first
  terrain: Picture[]; // for the highlight
  finale: View;
}

export interface FilmResult { film: Film; unreadable: number; missingMaps: number }

/** Reads the routes, works out the journey and pictures the maps it passes over. */
export async function buildFilm(
  year: number, activities: Activity[], previous: number, highlightId: string,
  onProgress: (f: number) => void, cancelled: () => boolean, separate = false,
): Promise<FilmResult | null> {
  const [planned, countries] = await Promise.all([
    planYear(year, activities, previous, highlightId, (f) => onProgress(f * 0.35), cancelled, separate),
    loadCountries(),
  ]);
  if (!planned || cancelled()) return null;
  const { plan, unreadable } = planned;

  const steps = [4.4, 2.2, 0];
  const total = plan.stops.length * steps.length + 1 + (plan.highlight ? 2 : 0);
  let shots = 0, missingMaps = 0;
  const shot = () => onProgress(0.35 + (0.65 * ++shots) / total);

  const pictures: Picture[] = [];
  const visited: Country[] = [];
  let finale: View = { lon: 0, lat: 20, width: 2.1 };
  if (plan.stops.length) {
    const camera = new Photographer(false);
    try {
      for (const stop of plan.stops) {
        // Named after where activities start, which can be a valley away from the middle of the map
        const starts = stop.items.flatMap((x) => (x.points ? [x.points] : []));
        const middle = (k: number) => (starts.map((p) => p[k]).sort((a, b) => a - b)[starts.length >> 1] * 180) / Math.PI;
        const lat = middle(0), lon = middle(1);
        let taken = 0, fit = Infinity;
        pictures.push(...(await camera.shoot(stop.view, steps, cancelled, () => {
          // The wider picture knows the cities, the closest one the villages
          if (++taken >= 2) {
            const found = camera.nameNear(lon, lat);
            if (found.score < fit) [stop.name, fit] = [found.name, found.score];
          }
          shot();
        })));
        if (cancelled()) return null;
        const start = stop.items.find((x) => x.points)!.points!;
        const country = countryAt(countries, (start[1] * 180) / Math.PI, (start[0] * 180) / Math.PI);
        if (country) {
          stop.country = SHORT[country.properties.name] ?? country.properties.name;
          if (!visited.includes(country)) visited.push(country);
        }
        // Both parts of a place carry one name
        const twin = plan.stops.find((s) => s.place === stop.place);
        if (twin && twin !== stop) [stop.name, stop.country] = [twin.name, twin.country];
      }
      finale = finalView(plan, visited);
      if (visited.length <= 1) pictures.push(...(await camera.shoot(finale, [0], cancelled, shot)));
    } finally { missingMaps += camera.failed; camera.close(); }
  }
  if (cancelled()) return null;
  // Sharper pictures go on top, whichever place they belong to
  pictures.sort((a, b) => a.scale - b.scale);
  let terrain: Picture[] = [];
  if (plan.highlight) {
    const camera = new Photographer(true);
    try {
      terrain = await camera.shoot(plan.highlight.view, [2.2, 0], cancelled, shot);
    } finally { missingMaps += camera.failed; camera.close(); }
    if (cancelled()) return null;
  }

  return { film: { plan, countries, visited, pictures, terrain, finale }, unreadable, missingMaps };
}

/** Where the film ends: the region that holds every place, or the globe for a year abroad. */
function finalView(plan: YearPlan, visited: Country[]): View {
  const stops = placesOf(plan);
  let x = 0, y = 0, z = 0;
  for (const { view } of stops) {
    const a = (view.lat * Math.PI) / 180, o = (view.lon * Math.PI) / 180;
    x += Math.cos(a) * Math.cos(o); y += Math.cos(a) * Math.sin(o); z += Math.sin(a);
  }
  const middle = { lon: (Math.atan2(y, x) * 180) / Math.PI, lat: (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI };
  if (visited.length > 1) return { lon: middle.lon, lat: middle.lat * 0.8, width: 2.1 };
  const lons = stops.map((s) => s.view.lon), lats = stops.map((s) => s.view.lat);
  const lon = (Math.min(...lons) + Math.max(...lons)) / 2, lat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const reach = Math.max(...stops.map((s) => geoDistance([s.view.lon, s.view.lat], [lon, lat]) + s.view.width / 4));
  return { lon, lat, width: Math.max(reach * 2 * 1.35, 0.02) };
}
