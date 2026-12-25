import { Map as MapLibre, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { View } from './plan';

setWorkerUrl(workerUrl);

export const CREDIT = 'MAP: OPENFREEMAP © OPENMAPTILES DATA FROM OPENSTREETMAP';
/** Width in layout units that a picture covers at its own zoom; the round window is smaller. */
const SIZE = 720;
const DENSITY = 1.75;
export const WINDOW = 436; // width of the round window the views are framed for

export interface Picture {
  canvas: HTMLCanvasElement;
  lon: number;
  lat: number;
  /** Pixels of layout per radian of globe at which the picture is life-size */
  scale: number;
  size: number;
}

function style(terrain: boolean): StyleSpecification {
  const c = terrain
    ? { land: '#3a4233', wood: '#2f3b28', water: '#16304a', major: '#a7a593', mid: '#77786a', minor: '#565a4c' }
    : { land: '#1e2129', wood: '#1b2a22', water: '#132d52', major: '#9a9fab', mid: '#686d79', minor: '#434853' };
  const road = (id: string, classes: string[], color: string, from: number, to: number, minzoom: number) => ({
    id, type: 'line' as const, source: 'omt', 'source-layer': 'transportation', minzoom,
    filter: ['match', ['get', 'class'], classes, true, false] as never,
    layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const },
    paint: { 'line-color': color, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 6, from, 15, to] as never },
  });
  const fill = (id: string, layer: string, color: string, filter?: unknown) => ({
    id, type: 'fill' as const, source: 'omt', 'source-layer': layer,
    ...(filter ? { filter: filter as never } : {}), paint: { 'fill-color': color, 'fill-antialias': true },
  });
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      dem: {
        type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 13,
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
      },
    },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': c.land } },
      fill('wood', 'landcover', c.wood, ['match', ['get', 'class'], ['wood', 'grass'], true, false]),
      fill('park', 'park', c.wood),
      {
        id: 'relief', type: 'hillshade', source: 'dem',
        paint: {
          'hillshade-exaggeration': terrain ? 0.75 : 0.28,
          'hillshade-shadow-color': terrain ? '#0b0f08' : '#07080c',
          'hillshade-highlight-color': terrain ? '#8f967c' : '#4a5060',
          'hillshade-accent-color': '#000000',
        },
      },
      fill('water', 'water', c.water),
      road('minor', ['minor', 'service'], c.minor, 0.1, 2, 11),
      road('path', ['path', 'track'], c.minor, 0.1, 1, 13),
      road('mid', ['secondary', 'tertiary'], c.mid, 0.4, 3.4, 8),
      road('major', ['motorway', 'trunk', 'primary'], c.major, 0.7, 5, 5),
      {
        id: 'names', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 7,
        filter: ['match', ['get', 'class'], ['city', 'town', 'village', 'suburb'], true, false],
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['match', ['get', 'class'], 'city', 17, 'town', 14, 11.5],
          'symbol-sort-key': ['get', 'rank'], 'text-padding': 14,
        },
        paint: { 'text-color': '#c9ccd4', 'text-halo-color': terrain ? '#1d2219' : '#14161c', 'text-halo-width': 1.4 },
      },
    ],
  };
}

const scaleAt = (zoom: number, lat: number) => (512 * 2 ** zoom) / (2 * Math.PI * Math.cos((lat * Math.PI) / 180));
const zoomFor = (v: View) => Math.log2(((WINDOW / v.width) * 2 * Math.PI * Math.cos((v.lat * Math.PI) / 180)) / 512);

/**
 * A copy made of plain pixels. A canvas drawn from the map keeps relying on the
 * graphics card, and a film's worth of those crashes some cards halfway through,
 * leaving black frames. Only going through the pixels cuts that tie.
 */
function detached(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): HTMLCanvasElement {
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.getContext('2d', { willReadFrequently: true })!.putImageData(ctx.getImageData(0, 0, canvas.width, canvas.height), 0, 0);
  canvas.width = canvas.height = 0; // gives the memory back right away
  return copy;
}

/** Takes still pictures of the map, so that the film never waits for the network. */
export class Photographer {
  private map: MapLibre;
  private holder = document.createElement('div');
  failed = 0;

  constructor(terrain: boolean) {
    this.holder.style.cssText = `position:fixed;left:-${SIZE * 2}px;top:0;width:${SIZE}px;height:${SIZE}px;pointer-events:none`;
    this.holder.setAttribute('aria-hidden', 'true');
    document.body.append(this.holder);
    this.map = new MapLibre({
      container: this.holder, style: style(terrain), interactive: false, attributionControl: false,
      fadeDuration: 0, pixelRatio: DENSITY, canvasContextAttributes: { preserveDrawingBuffer: true },
      center: [0, 0], zoom: 1,
    });
    this.map.on('error', (e) => console.warn('map', e.error?.message));
  }

  close() {
    this.map.remove();
    this.holder.remove();
  }

  /** Pictures of one view, from the region around it down to the streets. */
  async shoot(view: View, steps: number[], cancelled: () => boolean, onShot: () => void): Promise<Picture[]> {
    const out: Picture[] = [];
    const close = Math.min(15.5, zoomFor(view));
    for (const step of steps) {
      if (cancelled()) return out;
      const zoom = close - step;
      // After two failures in a row there is no connection worth waiting for
      if (zoom < 3 || this.failed >= 2) { onShot(); continue; }
      this.map.jumpTo({ center: [view.lon, view.lat], zoom });
      const ready = await new Promise<boolean>((done) => {
        const timer = setTimeout(() => done(this.map.areTilesLoaded()), 20000);
        this.map.once('idle', () => { clearTimeout(timer); done(true); });
        this.map.triggerRepaint();
      });
      onShot();
      if (!ready || !this.map.isSourceLoaded('omt')) { this.failed++; continue; }
      const src = this.map.getCanvas();
      const canvas = document.createElement('canvas');
      canvas.width = src.width;
      canvas.height = src.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(src, 0, 0);
      // Soft round edge, so a picture melts into the wider one beneath it
      const r = canvas.width / 2;
      const edge = ctx.createRadialGradient(r, r, r * 0.74, r, r, r * 0.99);
      edge.addColorStop(0, '#000');
      edge.addColorStop(1, 'transparent');
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      out.push({ canvas: detached(canvas, ctx), lon: view.lon, lat: view.lat, scale: scaleAt(zoom, view.lat), size: SIZE });
    }
    return out;
  }

  /** The best-known town near a point, among those on the last picture. Lower scores fit better. */
  nameNear(lon: number, lat: number): { name: string; score: number } {
    const weight: Record<string, number> = { city: 7, town: 2.4, village: 1 };
    let best = '', score = Infinity;
    for (const f of this.map.querySourceFeatures('omt', { sourceLayer: 'place' })) {
      const w = weight[f.properties.class as string];
      if (!w || f.geometry.type !== 'Point') continue;
      const [x, y] = f.geometry.coordinates;
      const d = Math.hypot((x - lon) * Math.cos((lat * Math.PI) / 180), y - lat) * 111;
      if (d > 25) continue; // a famous city over the hill is not where you were
      const s = (d + 1.5) / w;
      if (s < score) {
        score = s;
        best = String(f.properties['name:en'] ?? f.properties['name:latin'] ?? f.properties.name ?? '');
      }
    }
    return { name: best, score };
  }
}
