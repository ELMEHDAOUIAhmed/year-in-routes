import { MAX_POINTS } from '../data/geo';
import { seeded } from '../random';
import { begin, clamp, drawHeader, drawRoute, drawTip, drawTotals, mix, ramp, rgba, smooth, THEMES, W, type RGB, type ThemeName } from './base';
import { MONTHS, type Recap, type Vec3 } from './build';

// Timeline, in seconds
const FLY_TO = 10.2; // the dot reaches the last run
const BACK_FROM = 12.1; // the camera reverses out of the year
const TRACE = [12.95, 13.9]; // the longest run is drawn on top

const FOCAL = 800;
const AHEAD = 2.2; // how far the dot flies in front of the camera, in route radii
const NEAR = 0.14;
const CENTER = { x: 360, y: 450 };
const HERO = { x: 360, y: 412, r: 285 };

interface Pose { c: Vec3; u: Vec3; v: Vec3 }
interface Course { poses: Pose[]; length: number; crossed: number[] }

const courses = new WeakMap<Recap, Course>();

/** Hangs the runs along the way in date order: most upright, every third one lying flat. */
function plot(recap: Recap): Course {
  const known = courses.get(recap);
  if (known) return known;
  const n = recap.runs.length;
  const rand = seeded(recap.year);
  const length = Math.min(46, Math.max(14, n * 0.9)) + Math.min(30, Math.max(0, (n - 172) * 0.05));
  const poses: Pose[] = [];
  const crossed: number[] = [];
  for (let i = 0; i < n; i++) {
    const z = n > 1 ? (i / (n - 1)) * length : length / 2;
    const spread = () => rand() - 0.5;
    if (i % 3 === 1) {
      const roll = spread() * 0.35;
      const height = (rand() < 0.3 ? 1 : -1) * (0.28 + rand() * 0.5);
      poses.push({ c: [spread() * 0.9, height, z], u: [1.1, roll, 0], v: [0, spread() * 0.25, 1.1] });
    } else {
      const yaw = spread() * 0.9, pitch = spread() * 0.7;
      poses.push({
        c: [spread() * 1.1, spread() * 0.8, z],
        u: [Math.cos(yaw), 0, Math.sin(yaw)],
        v: [-Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch), Math.sin(pitch) * Math.cos(yaw)],
      });
    }
    crossed.push(((z + START) / (length + START)) * FLY_TO);
  }
  const course = { poses, length, crossed };
  courses.set(recap, course);
  return course;
}
const START = 1.8; // the dot sets off this far before the first run

/** Sideways sway of the flight path. */
const sway = (z: number) => 0.24 * Math.sin(z * 0.85 + 0.6) + 0.16 * Math.sin(z * 0.37 + 2);

const sx = new Float32Array(MAX_POINTS);
const sy = new Float32Array(MAX_POINTS);
const sd = new Float32Array(MAX_POINTS);

function path(ctx: CanvasRenderingContext2D, from: number, to: number) {
  ctx.beginPath();
  ctx.moveTo(sx[from], sy[from]);
  for (let i = from + 1; i <= to; i++) ctx.lineTo(sx[i], sy[i]);
}

/** A flight along the year with the camera behind a moving dot, then a look back at all of it. */
export function drawFlight(ctx: CanvasRenderingContext2D, recap: Recap, t: number, themeName: ThemeName) {
  const { runs, hero } = recap;
  const theme = THEMES[themeName];
  const { top, bottom } = begin(ctx, themeName);
  const { poses, length, crossed } = plot(recap);
  const n = runs.length;

  const speed = (length + START) / FLY_TO;
  const dot = t * speed - START;
  const back = ramp(t, BACK_FROM, 15);
  const returning = back > 0;
  // Fast at first, then an ever slower drift
  const camZ = returning ? length + 1.5 + (-2.7 - length - 1.5) * (1 - (1 - back) ** 5) : dot - AHEAD;
  const settle = smooth(ramp(t, BACK_FROM, 13.2));
  const camX = returning ? sway(dot) * 0.8 * (1 - settle) : sway(dot) * 0.8;

  const totals = { distance: 0, time: 0, up: 0, count: 0 };
  let month = 0;
  for (let i = 0; i < n; i++) {
    const p = smooth(ramp(t, crossed[i], crossed[i] + 0.35));
    totals.distance += runs[i].distance * p;
    totals.time += runs[i].movingTime * p;
    totals.up += runs[i].elevation * p;
    if (t >= crossed[i]) {
      totals.count++;
      month = runs[i].month;
    }
  }
  if (n && !totals.count) month = runs[0].month;

  // Track laps pile up on themselves, so each lap is drawn lighter
  const fewest = runs.reduce((m, r) => (r.route ? Math.min(m, r.route.length) : m), Infinity);
  const density = Math.min(1, Math.max(0.45, 1.05 - n / 900));
  ctx.lineCap = 'butt'; // pieces of one route meet without darker beads at the joints
  for (let i = n - 1; i >= 0; i--) {
    const route = runs[i].route;
    if (!route || (returning && i === hero)) continue;
    const { c, u, v } = poses[i];
    const reach = Math.abs(u[2]) + Math.abs(v[2]);
    if (c[2] + reach - camZ < NEAR) continue;
    if (!returning && c[2] - reach - camZ > 24) continue;

    const len = route.length / 2;
    for (let k = 0; k < len; k++) {
      const px = route[k * 2], py = route[k * 2 + 1];
      const d = c[2] + u[2] * px + v[2] * py - camZ;
      sd[k] = d;
      const f = FOCAL / Math.max(d, NEAR);
      sx[k] = CENTER.x + (c[0] + u[0] * px + v[0] * py - camX) * f;
      sy[k] = CENTER.y - (c[1] + u[1] * px + v[1] * py) * f;
    }

    const heat = returning ? 0 : smooth(ramp(t, crossed[i], crossed[i] + 0.12));
    const color: RGB = mix(theme.ink, theme.orange, heat);
    // Line weight and strength follow depth, so split the route into bands of similar depth
    const stroke = (from: number, to: number) => {
      const d = sd[(from + to) >> 1];
      if (d < NEAR) return;
      const fog = returning ? 0.2 + 0.42 * Math.exp(-(d - 3) / 9) : Math.exp(-Math.max(0, d - AHEAD) / 6);
      const alpha = clamp(fog) * smooth(ramp(d, 0.3, 1)) * (heat > 0 ? 1 : 0.85 * density * Math.min(1, (1.3 * fewest) / route.length));
      if (alpha < 0.015) return;
      const width = Math.min(9, Math.max(0.6, (returning ? 1 : 1.25 + 0.9 * heat) * (AHEAD / d) ** 0.9));
      path(ctx, from, to);
      if (heat > 0) {
        ctx.lineWidth = width * 3.4;
        ctx.strokeStyle = rgba(color, 0.17 * alpha * heat);
        ctx.stroke();
      }
      ctx.lineWidth = width;
      ctx.strokeStyle = rgba(color, alpha);
      ctx.stroke();
    };
    const band = (k: number) => (sd[k] < NEAR ? -99 : Math.floor(Math.log(sd[k]) * 4));
    let from = 0;
    for (let k = 1; k < len; k++) {
      if (band(k) !== band(from) || k === len - 1) {
        // Skip pieces that touch the camera plane: their ends are far off screen anyway
        if (sd[from] >= NEAR && sd[k] >= NEAR) stroke(from, k);
        from = k;
      }
    }
  }
  ctx.lineCap = 'round';

  // The dot and its trail, a ribbon that widens towards the camera
  const trail = smooth(ramp(t, 0, 0.45)) * (1 - smooth(ramp(t, BACK_FROM - 0.15, BACK_FROM + 0.25)));
  if (trail > 0) {
    const steps = 48;
    const last = returning ? BACK_FROM * speed - START : dot;
    const at = (k: number) => {
      const d = AHEAD - (AHEAD - 0.5) * (k / steps);
      return {
        x: CENTER.x + ((sway(last - (AHEAD - d)) - sway(last) * 0.8) * FOCAL) / d,
        y: CENTER.y + (0.42 * (1 - d / AHEAD) * FOCAL) / d,
        w: 1.6 * (AHEAD / d) ** 1.75,
      };
    };
    ctx.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      for (let j = 0; j <= steps; j++) {
        const k = side < 0 ? j : steps - j;
        const p = at(k), q = at(Math.min(steps, k + 1)), o = at(Math.max(0, k - 1));
        const l = Math.hypot(q.x - o.x, q.y - o.y) || 1;
        ctx.lineTo(p.x - (side * p.w * (q.y - o.y)) / l, p.y + (side * p.w * (q.x - o.x)) / l);
      }
    }
    ctx.closePath();
    ctx.fillStyle = rgba(theme.orange, trail);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(at(0).x, at(0).y, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = rgba(theme.ink, trail);
    ctx.fill();
  }

  // Everything dissolves before it reaches the figures and the top edge
  const fade = (from: number, to: number) => {
    const g = ctx.createLinearGradient(0, from, 0, to);
    g.addColorStop(0, rgba(theme.bg, 0));
    g.addColorStop(1, rgba(theme.bg, 1));
    ctx.fillStyle = g;
  };
  fade(670, 775);
  ctx.fillRect(0, 670, W, bottom - 670);
  fade(top + 100, top);
  ctx.fillRect(0, top, W, 100);

  if (hero >= 0 && t > TRACE[0]) {
    const p = smooth(ramp(t, TRACE[0], TRACE[1]));
    drawRoute(ctx, runs[hero].route!, p, HERO, theme.orange, 1, 3.6, 1);
    drawTip(ctx, runs[hero].route!, p, HERO, theme.ink, 1 - smooth(ramp(t, TRACE[1], TRACE[1] + 0.3)), 6.5);
  }

  const named = hero >= 0 && t > TRACE[0] - 0.1;
  drawHeader(
    ctx, recap.year, theme.ink,
    named ? recap.heroLabel : n ? MONTHS[month] : '',
    named ? rgba(theme.orange, 1) : rgba(theme.ink, smooth(ramp(t, 0.2, 0.4))),
  );
  drawTotals(ctx, recap, totals, theme, smooth(ramp(t, 10.8, 11.2)));
}
