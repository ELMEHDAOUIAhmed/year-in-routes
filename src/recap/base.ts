import type { Recap } from './build';

export const DURATION = 15;
export const W = 720; // every size below is in these units; the canvas scales them

export type ThemeName = 'light' | 'dark';
export type RGB = [number, number, number];

export const THEMES: Record<ThemeName, { bg: RGB; ink: RGB; orange: RGB }> = {
  light: { bg: [232, 232, 230], ink: [20, 20, 20], orange: [252, 76, 2] },
  dark: { bg: [32, 32, 33], ink: [250, 250, 250], orange: [252, 76, 2] },
};

export const DISPLAY = '"Archivo Variable", "Arial Black", sans-serif';
export const MONO = '"JetBrains Mono Variable", monospace';

export const loadFonts = () =>
  Promise.all([document.fonts.load(`900 expanded 100px ${DISPLAY}`, '0123456789KM'), document.fonts.load(`700 16px ${MONO}`)]);

export const clamp = (x: number) => Math.min(1, Math.max(0, x));
export const ramp = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const smooth = (x: number) => x * x * (3 - 2 * x);
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
export const rgba = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const mix = (a: RGB, b: RGB, f: number): RGB => [
  Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f),
];

export interface Totals {
  distance: number;
  time: number;
  up: number;
  count: number;
}

/** Clears the canvas and sets it up in 720-wide units, with the 960-tall layout centred. */
export function begin(ctx: CanvasRenderingContext2D, theme: ThemeName): { top: number; bottom: number } {
  const scale = ctx.canvas.width / W;
  const height = ctx.canvas.height / scale;
  const offset = (height - 960) / 2;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = rgba(THEMES[theme].bg, 1);
  ctx.fillRect(0, 0, W, height);
  ctx.translate(0, offset);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.textBaseline = 'alphabetic';
  return { top: -offset, bottom: 960 + offset };
}

const FIRST = 0.35; // seconds before the first run starts
/** When run `i` of `n` starts and stops drawing, if all are done by `until`. */
export function drawSpan(i: number, n: number, until: number): [number, number] {
  const dur = Math.min(1.6, Math.max(0.95, 14 / n));
  const from = FIRST + (n > 1 ? i / (n - 1) : 0) * (until - FIRST - dur);
  return [from, from + dur];
}

export interface Place { x: number; y: number; r: number }

const tipIndex = (route: Float32Array, p: number) => Math.max(1, Math.round(p * (route.length / 2 - 1)));

/** Draws the first `p` (0 to 1) of a flat route, with a soft halo of strength `glow`. */
export function drawRoute(
  ctx: CanvasRenderingContext2D, route: Float32Array, p: number, at: Place, color: RGB, alpha: number, width: number, glow: number,
) {
  const last = tipIndex(route, p);
  ctx.beginPath();
  for (let k = 0; k <= last; k++) ctx.lineTo(at.x + route[k * 2] * at.r, at.y - route[k * 2 + 1] * at.r);
  for (const [w, a] of [[4.6, 0.08 * glow], [2.5, 0.18 * glow], [1, 1]]) {
    if (a <= 0) continue;
    ctx.lineWidth = width * w;
    ctx.strokeStyle = rgba(color, a * alpha);
    ctx.stroke();
  }
}

/** The dot at the front of a route that is `p` of the way drawn. */
export function drawTip(ctx: CanvasRenderingContext2D, route: Float32Array, p: number, at: Place, color: RGB, alpha: number, size: number) {
  if (alpha <= 0) return;
  const k = tipIndex(route, p);
  ctx.beginPath();
  ctx.arc(at.x + route[k * 2] * at.r, at.y - route[k * 2 + 1] * at.r, size, 0, Math.PI * 2);
  ctx.fillStyle = rgba(color, alpha);
  ctx.fill();
}

/** The line at the top: the year, and on the right a month or the longest run. */
export function drawHeader(ctx: CanvasRenderingContext2D, year: number, color: RGB, right: string, rightColor: string) {
  ctx.font = `700 21px ${MONO}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = rgba(color, 1);
  ctx.fillText(String(year), 43, 58);
  ctx.textAlign = 'right';
  ctx.fillStyle = rightColor;
  ctx.fillText(right, 677, 58);
  ctx.textAlign = 'left';
}

function fitText(ctx: CanvasRenderingContext2D, text: string, size: number, room: number): number {
  ctx.font = `900 expanded ${size}px ${DISPLAY}`;
  const w = ctx.measureText(text).width;
  return w > room ? (size * room) / w : size;
}

/** The big distance and the three figures under it. `unitIn` fades in the KM. */
export function drawTotals(ctx: CanvasRenderingContext2D, recap: Recap, totals: Totals, theme: (typeof THEMES)[ThemeName], unitIn: number) {
  const whole = (x: number) => Math.floor(x + 1e-6).toLocaleString('en-US');
  const totalKm = whole(recap.runs.reduce((s, r) => s + r.distance, 0) / 1000);
  const size = fitText(ctx, totalKm, 140, 545);
  ctx.font = `900 expanded ${size}px ${DISPLAY}`;
  ctx.fillStyle = rgba(theme.ink, 1);
  const km = whole(totals.distance / 1000);
  ctx.fillText(km, 36, 868);
  if (unitIn > 0) {
    const x = 36 + ctx.measureText(km).width + 12;
    ctx.font = `900 expanded 42px ${DISPLAY}`;
    ctx.fillStyle = rgba(theme.ink, unitIn);
    ctx.fillText('KM', x, 868);
  }

  ctx.font = `700 17px ${MONO}`;
  ctx.fillStyle = rgba(theme.ink, 1);
  ctx.fillText(`${totals.count} ${totals.count === 1 ? 'ACTIVITY' : 'ACTIVITIES'}`, 43, 922);
  ctx.textAlign = 'center';
  const hours = Math.floor(totals.time / 3600);
  ctx.fillText(`${hours.toLocaleString('en-US')} ${hours === 1 ? 'HOUR' : 'HOURS'}`, 360, 922);
  ctx.textAlign = 'right';
  ctx.fillText(`+${whole(totals.up)} M`, 677, 922);
  ctx.textAlign = 'left';
}
