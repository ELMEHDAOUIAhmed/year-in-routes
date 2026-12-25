import { MAX_POINTS } from '../data/geo';
import { begin, drawHeader, drawSpan, drawTotals, DURATION, easeInOut, mix, MONO, ramp, rgba, smooth, THEMES, type RGB, type ThemeName } from './base';
import { MONTHS, type Recap, type Run } from './build';

// Timeline, in seconds
const DRAW_TO = 8.5;
const COOL = 0.7; // orange fading to ink
const MORPH_FROM = 9.1;
const MORPH_TO = 10.7;
const TURN_FROM = 9;

const COL_X = [149, 361, 573];
const ROW_Y = [162, 325, 487, 650];
const CELL_R = 71;
const GLOBE = { x: 360, y: 408, r: 299 };


/** Scratch buffers, so that playback does not create garbage every frame. */
const sx = new Float32Array(MAX_POINTS);
const sy = new Float32Array(MAX_POINTS);
const sz = new Float32Array(MAX_POINTS);

function line(ctx: CanvasRenderingContext2D, from: number, to: number) {
  ctx.beginPath();
  ctx.moveTo(sx[from], sy[from]);
  for (let i = from + 1; i <= to; i++) ctx.lineTo(sx[i], sy[i]);
  ctx.stroke();
}

function glowLine(ctx: CanvasRenderingContext2D, to: number, color: RGB, alpha: number, width: number) {
  for (const [w, a] of [[6, 0.1], [3.2, 0.2], [1, 1]] as const) {
    ctx.lineWidth = width * w;
    ctx.strokeStyle = rgba(color, a * alpha);
    line(ctx, 0, to);
  }
}

function gridPoints(run: Run, count: number) {
  const cx = COL_X[run.month % 3];
  const cy = ROW_Y[Math.floor(run.month / 3)];
  const r = run.route!;
  for (let i = 0; i < count; i++) {
    sx[i] = cx + r[i * 2] * CELL_R;
    sy[i] = cy - r[i * 2 + 1] * CELL_R;
    sz[i] = 1;
  }
}

/** Wraps the flat route onto the globe, blended by `m` with its place in the calendar. */
function globePoints(run: Run, count: number, yaw: number, m: number) {
  const { c, e, n, spread } = run.globe;
  const r = run.route!;
  const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  const tilt = 0.12;
  const cosT = Math.cos(tilt), sinT = Math.sin(tilt);
  const cx = COL_X[run.month % 3];
  const cy = ROW_Y[Math.floor(run.month / 3)];
  for (let i = 0; i < count; i++) {
    const px = r[i * 2], py = r[i * 2 + 1];
    const d = Math.hypot(px, py);
    const a = d * spread;
    const cosA = Math.cos(a);
    const k = d > 1e-6 ? Math.sin(a) / d : 0;
    const x = c[0] * cosA + (e[0] * px + n[0] * py) * k;
    const y = c[1] * cosA + (e[1] * px + n[1] * py) * k;
    const z = c[2] * cosA + (e[2] * px + n[2] * py) * k;
    const rx = x * cosY + z * sinY;
    const rz = z * cosY - x * sinY;
    const ry = y * cosT - rz * sinT;
    const depth = rz * cosT + y * sinT;
    sx[i] = GLOBE.x + rx * GLOBE.r;
    sy[i] = GLOBE.y - ry * GLOBE.r;
    sz[i] = depth;
    if (m < 1) {
      sx[i] = cx + px * CELL_R + (sx[i] - cx - px * CELL_R) * m;
      sy[i] = cy - py * CELL_R + (sy[i] - cy + py * CELL_R) * m;
      sz[i] = 1 + (depth - 1) * m;
    }
  }
}

/** Draws the current buffer in pieces: strong in front of the globe, faint behind it. */
function globeLine(count: number, stroke: (from: number, to: number, front: boolean) => void) {
  let from = 0;
  let front = sz[0] >= 0;
  for (let i = 1; i < count; i++) {
    const f = sz[i] >= 0;
    if (f !== front || i === count - 1) {
      stroke(from, i, front);
      from = i;
      front = f;
    }
  }
}

/** The calendar that fills up month by month, then wraps onto a globe. */
export function drawGlobe(ctx: CanvasRenderingContext2D, recap: Recap, t: number, themeName: ThemeName) {
  const { runs, hero } = recap;
  const theme = THEMES[themeName];
  const n = runs.length;
  begin(ctx, themeName);

  // Progress of every run and the running totals
  const seen = new Float32Array(n);
  const active = new Array<boolean>(12).fill(false);
  const started = new Array<boolean>(12).fill(false);
  let distance = 0, time = 0, up = 0, count = 0;
  for (let i = 0; i < n; i++) {
    const [from, to] = drawSpan(i, n, DRAW_TO);
    const p = smooth(ramp(t, from, to));
    seen[i] = p;
    distance += runs[i].distance * p;
    time += runs[i].movingTime * p;
    up += runs[i].elevation * p;
    if (t >= from) {
      count++;
      started[runs[i].month] = true;
      if (t < to) active[runs[i].month] = true;
    }
  }

  const morphing = t > MORPH_FROM;
  const yaw = -1.75 + 1.8 * Math.sin((ramp(t, TURN_FROM, DURATION) * Math.PI) / 2);
  const globeIn = smooth(ramp(t, MORPH_TO - 0.7, MORPH_TO + 0.2));

  if (globeIn > 0) {
    ctx.beginPath();
    ctx.arc(GLOBE.x, GLOBE.y, GLOBE.r, 0, Math.PI * 2);
    ctx.fillStyle = rgba(theme.ink, 0.025 * globeIn);
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = rgba(theme.ink, 0.75 * globeIn);
    ctx.stroke();
  }

  // Denser years get lighter lines, so the shapes stay readable
  const inkAlpha = Math.min(0.85, Math.max(0.45, 0.85 - n / 900));
  const heroOn = hero >= 0 ? smooth(ramp(t, 9.2, 10.8)) : 0;

  // Two passes keep orange on top of ink
  const hot: number[] = [];
  for (let i = 0; i < n; i++) {
    const run = runs[i];
    if (!run.route || seen[i] <= 0) continue;
    const heat = 1 - smooth(ramp(t, drawSpan(i, n, DRAW_TO)[1], drawSpan(i, n, DRAW_TO)[1] + COOL));
    if (heat > 0.01 || (i === hero && heroOn > 0)) { hot.push(i); continue; }
    const len = run.route.length / 2;
    if (!morphing) {
      gridPoints(run, len);
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = rgba(theme.ink, inkAlpha);
      line(ctx, 0, len - 1);
    } else {
      const delay = (Math.floor(run.month / 3) * 0.16 + (i % 7) * 0.03);
      const m = easeInOut(ramp(t, MORPH_FROM + delay, MORPH_TO - 0.66 + delay));
      globePoints(run, len, yaw, m);
      ctx.lineWidth = 0.9 + 0.3 * m;
      const back = inkAlpha + (0.13 - inkAlpha) * m;
      globeLine(len, (a, b, front) => {
        ctx.strokeStyle = rgba(theme.ink, front ? inkAlpha : back);
        line(ctx, a, b);
      });
    }
  }
  for (const i of hot) {
    const run = runs[i];
    const len = run.route!.length / 2;
    const heat = 1 - smooth(ramp(t, drawSpan(i, n, DRAW_TO)[1], drawSpan(i, n, DRAW_TO)[1] + COOL));
    if (!morphing && !(i === hero && heroOn > 0)) {
      const to = Math.max(1, Math.round(seen[i] * (len - 1)));
      gridPoints(run, len);
      const color = mix(theme.ink, theme.orange, heat);
      glowLine(ctx, to, color, inkAlpha + (1 - inkAlpha) * heat, 0.9 + 1.1 * heat);
      if (seen[i] < 1) {
        ctx.beginPath();
        ctx.arc(sx[to], sy[to], 3.6, 0, Math.PI * 2);
        ctx.fillStyle = rgba(theme.ink, 1);
        ctx.fill();
      }
    } else {
      const m = easeInOut(ramp(t, MORPH_FROM + 0.4, MORPH_TO - 0.1));
      globePoints(run, len, yaw, m);
      const color = mix(theme.ink, theme.orange, heroOn);
      globeLine(len, (a, b, front) => {
        for (const [w, alpha] of [[7, 0.1], [3.4, 0.2], [1, 1]] as const) {
          ctx.lineWidth = (0.9 + 2.1 * heroOn) * w;
          ctx.strokeStyle = rgba(color, alpha * (front ? 1 : 0.18) * (w > 1 ? heroOn : 1));
          line(ctx, a, b);
        }
      });
    }
  }

  // Text
  const labels = 1 - smooth(ramp(t, 9, 9.5));
  drawHeader(ctx, recap.year, theme.ink, heroOn > 0 ? recap.heroLabel : '', rgba(theme.orange, smooth(ramp(t, 10.6, 11.1))));
  if (labels > 0) {
    ctx.font = `700 15px ${MONO}`;
    for (let m = 0; m < 12; m++) {
      const color = active[m] ? theme.orange : theme.ink;
      ctx.fillStyle = rgba(color, (started[m] ? 1 : 0.35) * labels);
      ctx.fillText(MONTHS[m], COL_X[m % 3] - 106, ROW_Y[Math.floor(m / 3)] - 57);
    }
  }
  drawTotals(ctx, recap, { distance, time, up, count }, theme, smooth(ramp(t, 8.6, 9)));
}
