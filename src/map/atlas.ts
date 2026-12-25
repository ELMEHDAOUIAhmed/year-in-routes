import { geoContains } from 'd3-geo';
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { feature } from 'topojson-client';

export type Country = Feature<Polygon | MultiPolygon, { name: string }>;

let loaded: Promise<Country[]> | null = null;

/** Country shapes from Natural Earth, bundled with the app. */
export function loadCountries(): Promise<Country[]> {
  return (loaded ??= import('world-atlas/countries-50m.json').then((m) => {
    const topo = m.default as never as Parameters<typeof feature>[0] & { objects: { countries: never } };
    return (feature(topo, topo.objects.countries) as never as FeatureCollection<Polygon | MultiPolygon, { name: string }>).features;
  }));
}

/** The country at a point. The shapes are simplified, so coastal points also look around. */
export function countryAt(countries: Country[], lon: number, lat: number): Country | null {
  for (const r of [0, 0.08, 0.25, 0.6]) {
    for (let a = 0; a < (r ? 8 : 1); a++) {
      const p: [number, number] = [lon + r * Math.cos((a * Math.PI) / 4), lat + r * Math.sin((a * Math.PI) / 4)];
      const hit = countries.find((c) => geoContains(c, p));
      if (hit) return hit;
    }
  }
  return null;
}
