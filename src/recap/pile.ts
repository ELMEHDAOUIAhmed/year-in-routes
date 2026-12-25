import { begin, drawHeader, drawRoute, drawSpan, drawTip, drawTotals, mix, ramp, rgba, smooth, THEMES, type ThemeName } from './base';
import { MONTHS, type Recap } from './build';

// Timeline, in seconds
const DRAW_TO = 11;
const COOL = 0.6; // orange fading to ink
const TRACE = [11.7, 13.1]; // the longest run is drawn on top

const PLACE = { x: 360, y: 408, r: 310 };

interface Layer { canvas: HTMLCanvasElement; recap: Recap; theme: ThemeName; count: number }
const layers = new WeakMap<CanvasRenderingContext2D, Layer>();

/**
 * Finished runs never change, so they stay on a layer of their own and each is
 * drawn once. The layer starts over when time jumps back or the look changes.
 */
function settledLayer(
  ctx: CanvasRenderingContext2D, recap: Recap, theme: ThemeName, count: number,
  draw: (on: CanvasRenderingContext2D, i: number) => void,
): HTMLCanvasElement {
  const { width, height } = ctx.canvas;
  let l = layers.get(ctx);
  if (!l || l.recap !== recap || l.theme !== theme || l.count > count || l.canvas.width !== width || l.canvas.height !== height) {
    const canvas = l?.canvas ?? document.createElement('canvas');
    canvas.width = width; // setting the size also clears it
    canvas.height = height;
    l = { canvas, recap, theme, count: 0 };
    layers.set(ctx, l);
  }
  const on = l.canvas.getContext('2d')!;
  on.setTransform(ctx.getTransform());
  on.lineJoin = on.lineCap = 'round';
  for (; l.count < count; l.count++) draw(on, l.count);
  return l.canvas;
}

/** Every run on one spot, each at the same size, until the year becomes a single knot. */
export function drawPile(ctx: CanvasRenderingContext2D, recap: Recap, t: number, themeName: ThemeName) {
  const { runs, hero } = recap;
  const theme = THEMES[themeName];
  begin(ctx, themeName);
  const n = runs.length;

  const totals = { distance: 0, time: 0, up: 0, count: 0 };
  const seen = new Float32Array(n);
  const heat = new Float32Array(n);
  let month = n ? runs[0].month : -1;
  let fewest = Infinity;
  for (let i = 0; i < n; i++) {
    const [from, to] = drawSpan(i, n, DRAW_TO);
    const p = smooth(ramp(t, from, to));
    seen[i] = p;
    heat[i] = 1 - smooth(ramp(t, to, to + COOL));
    totals.distance += runs[i].distance * p;
    totals.time += runs[i].movingTime * p;
    totals.up += runs[i].elevation * p;
    if (t >= from) {
      totals.count++;
      month = runs[i].month;
    }
    if (runs[i].route) fewest = Math.min(fewest, runs[i].route!.length);
  }

  // Busier years get lighter lines, and all of them step back for the longest run
  const ink = Math.min(0.75, Math.max(0.2, 0.8 - n / 420));
  let settled = 0;
  while (settled < n && heat[settled] <= 0.01) settled++;
  const layer = settledLayer(ctx, recap, themeName, settled, (on, i) => {
    const route = runs[i].route;
    // Track laps pile up on themselves, so each lap is drawn lighter
    if (route) drawRoute(on, route, 1, PLACE, theme.ink, ink * Math.min(1, (1.3 * fewest) / route.length), 1, 0);
  });
  ctx.save();
  ctx.resetTransform();
  ctx.globalAlpha = hero < 0 ? 1 : 1 - 0.45 * smooth(ramp(t, TRACE[0] - 0.4, TRACE[0] + 0.4));
  ctx.drawImage(layer, 0, 0);
  ctx.restore();

  for (let i = 0; i < n; i++) {
    const route = runs[i].route;
    if (!route || seen[i] <= 0 || heat[i] <= 0.01) continue;
    const h = heat[i];
    drawRoute(ctx, route, seen[i], PLACE, mix(theme.ink, theme.orange, h), ink + (1 - ink) * h, 1 + 2 * h, h);
    if (seen[i] < 1) drawTip(ctx, route, seen[i], PLACE, theme.ink, 1, 5);
  }

  const traced = hero >= 0 && t > TRACE[0];
  if (traced) {
    const p = smooth(ramp(t, TRACE[0], TRACE[1]));
    drawRoute(ctx, runs[hero].route!, p, PLACE, theme.orange, 1, 3.8, 1);
    drawTip(ctx, runs[hero].route!, p, PLACE, theme.ink, 1 - smooth(ramp(t, TRACE[1], TRACE[1] + 0.3)), 6.5);
  }

  drawHeader(
    ctx, recap.year, theme.ink,
    traced ? recap.heroLabel : month >= 0 ? MONTHS[month] : '',
    traced ? rgba(theme.orange, 1) : rgba(theme.ink, smooth(ramp(t, 0.2, 0.4))),
  );
  drawTotals(ctx, recap, totals, theme, smooth(ramp(t, 11, 11.4)));
}
