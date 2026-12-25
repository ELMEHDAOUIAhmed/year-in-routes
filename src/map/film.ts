import { geoInterpolate, geoOrthographic, geoPath } from 'd3-geo';
import { clamp, mix, MONO, ramp, rgba, smooth, W, type RGB } from '../recap/base';
import { MONTHS } from '../recap/build';
import { seeded } from '../random';
import type { Film, Profile } from './build';
import { placesOf, titleOf, type Item, type Stop, type View } from './plan';
import { groupOf, SPORTS, type Sport } from './sports';
import { CREDIT, type Picture } from './tiles';
import { cameraAt, groupShown, schedule, type Timeline } from './timeline';

const BG: RGB = [7, 7, 9];
const INK: RGB = [244, 244, 246];
const DIM: RGB = [140, 140, 148];
const ORANGE: RGB = [252, 84, 20];
const RAD = Math.PI / 180;

interface Layout { cx: number; cy: number; r: number; head: number; base: number }
const TALL: Layout = { cx: 360, cy: 462, r: 224, head: 112, base: 772 };
const SHORT: Layout = { cx: 360, cy: 352, r: 186, head: 56, base: 628 };

const font = (size: number, weight = 700) => `${weight} ${size}px ${MONO}`;
const fixed = (m: number) => (m / 1000).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const whole = (x: number) => Math.round(x).toLocaleString('en-US');
const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
const hours = (s: number) => `${Math.floor(s / 3600).toLocaleString('en-US')}H ${two((s % 3600) / 60)}M`;

/** Everything that stays the same from frame to frame. */
export function makeFilm(film: Film, profile: () => Profile, target = 0) {
  const line = schedule(film, target);
  // A year with many places can be longer than asked for; then it all plays faster
  const speed = target ? line.duration / target : 1;
  const items = [...film.plan.stops.flatMap((s) => s.items), ...film.plan.loose];
  return {
    duration: line.duration / speed,
    draw: (ctx: CanvasRenderingContext2D, t: number) => drawFilm(ctx, film, line, items, profile(), Math.min(t * speed, line.duration)),
  };
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: RGB, alpha = 1, align: CanvasTextAlign = 'left', weight = 700) {
  if (alpha <= 0.004) return;
  ctx.font = font(size, weight);
  ctx.textAlign = align;
  ctx.fillStyle = rgba(color, alpha);
  ctx.fillText(s, x, y);
}

/** Shrinks text that would not fit its room. */
function fitted(ctx: CanvasRenderingContext2D, s: string, size: number, room: number) {
  ctx.font = font(size, 800);
  return Math.min(size, (size * room) / (ctx.measureText(s).width || 1));
}

function drawFilm(
  ctx: CanvasRenderingContext2D, film: Film, line: Timeline, items: Item[], profile: Profile, t: number,
) {
  const { plan } = film;
  const scale = ctx.canvas.width / W;
  const height = ctx.canvas.height / scale;
  const at = height > 1100 ? TALL : SHORT;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = rgba(BG, 1);
  ctx.fillRect(0, 0, W, height);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.textBaseline = 'alphabetic';

  const lit = line.highlight
    ? smooth(ramp(t, line.highlight[0], line.highlight[0] + 0.4)) * (1 - smooth(ramp(t, line.highlight[1], line.highlight[1] + 0.35)))
    : 0;
  const ending = smooth(ramp(t, line.finale, line.finale + 0.6));

  drawWindow(ctx, film, line, at, t, lit, ending);
  drawDial(ctx, film, line, items, at, t, lit, ending);
  drawHead(ctx, film, line, profile, at, t);
  const year = 1 - lit;
  if (year > 0) drawYear(ctx, film, line, items, at, t, year, ending);
  if (lit > 0 && plan.highlight) drawHighlight(ctx, line, plan.highlight.item, at, t, lit);
}

// ---------- the round window ----------

function drawWindow(
  ctx: CanvasRenderingContext2D, film: Film, line: Timeline, at: Layout, t: number, lit: number, ending: number,
) {
  const { cx, cy, r } = at;
  const cam = cameraAt(line, t);
  const k = (2 * r) / cam.width; // layout pixels per radian of globe
  const lon0 = cam.lon * RAD, sin0 = Math.sin(cam.lat * RAD), cos0 = Math.cos(cam.lat * RAD);
  const project = (lat: number, lon: number): [number, number, boolean] => {
    const cosA = Math.cos(lat), sinA = Math.sin(lat), d = lon - lon0;
    return [
      cx + k * cosA * Math.sin(d), cy - k * (cos0 * sinA - sin0 * cosA * Math.cos(d)),
      sin0 * sinA + cos0 * cosA * Math.cos(d) > 0,
    ];
  };

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = 'rgb(10,12,22)';
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

  // How much of the window the sharpest map already covers
  const life = (p: Picture) => k / p.scale; // 1 when life-size
  // Fades in as the camera closes in, and out again before it would look blurred
  const shown = (p: Picture) => {
    const z = Math.log2(life(p));
    return smooth(ramp(z, -2.3, -1.1)) * (1 - smooth(ramp(z, 1.8, 2.6)));
  };
  const covered = film.pictures.some((p) => {
    const [x, y] = project(p.lat * RAD, p.lon * RAD);
    return shown(p) > 0.999 && Math.hypot(x - cx, y - cy) + r < p.size * 0.37 * life(p);
  });

  if (!covered) {
    const projection = geoOrthographic().rotate([-cam.lon, -cam.lat]).scale(k).translate([cx, cy]).precision(0.4)
      .clipAngle(Math.min(90, Math.asin(Math.min(1, (r * 1.25) / k)) / RAD));
    const path = geoPath(projection, ctx);
    ctx.beginPath();
    for (const c of film.countries) if (!film.visited.includes(c)) path(c);
    ctx.fillStyle = 'rgb(28,32,42)';
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = 'rgb(58,65,82)';
    ctx.stroke();
    ctx.beginPath();
    for (const c of film.visited) path(c);
    ctx.fillStyle = 'rgb(58,46,43)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(248,216,196,0.9)';
    ctx.stroke();
    if (k < r * 1.6) {
      // The edge of the globe, with a thin glow
      for (const [w, a] of [[12, 0.1], [6, 0.18], [2, 0.65]]) {
        ctx.beginPath();
        ctx.arc(cx, cy, Math.min(k, r) - 1, 0, Math.PI * 2);
        ctx.lineWidth = w;
        ctx.strokeStyle = `rgba(150,172,214,${a})`;
        ctx.stroke();
      }
    }
  }

  const picture = (p: Picture, alpha: number) => {
    const a = shown(p) * alpha;
    if (a < 0.01) return;
    const [x, y, front] = project(p.lat * RAD, p.lon * RAD);
    const s = p.size * life(p);
    if (!front || Math.abs(x - cx) > r + s / 2 || Math.abs(y - cy) > r + s / 2) return;
    ctx.globalAlpha = a;
    ctx.drawImage(p.canvas, x - s / 2, y - s / 2, s, s);
    ctx.globalAlpha = 1;
  };
  for (const p of film.pictures) picture(p, 1);
  for (const p of film.terrain) picture(p, lit);

  // Routes
  const stroke = (item: Item, p: number, width: number, color: RGB, alpha: number, glow: number) => {
    const pts = item.points!;
    const last = Math.max(1, Math.round(p * (pts.length / 2 - 1)));
    // Far away a route is only a few pixels: a handful of points will do
    const step = Math.max(1, Math.floor((cam.width / 0.004) ** 0.7));
    let tip: [number, number, boolean] = [0, 0, false];
    let near = false;
    ctx.beginPath();
    for (let i = 0; ; i = Math.min(last, i + step)) {
      tip = project(pts[i * 2], pts[i * 2 + 1]);
      if (!tip[2]) return null;
      if (Math.abs(tip[0] - cx) < r && Math.abs(tip[1] - cy) < r) near = true;
      ctx.lineTo(tip[0], tip[1]);
      if (i === last) break;
    }
    if (!near) return null;
    if (glow > 0) {
      for (const [w, a] of [[4.2, 0.12], [2.4, 0.22]]) {
        ctx.lineWidth = width * w;
        ctx.strokeStyle = rgba(color, a * glow * alpha);
        ctx.stroke();
      }
    }
    ctx.lineWidth = width;
    ctx.strokeStyle = rgba(color, alpha);
    ctx.stroke();
    return tip;
  };
  const dots: [number, number, number][] = [];
  const quiet = 1 - 0.75 * lit;
  const visible = { foot: groupShown(line, 'foot', t), bike: groupShown(line, 'bike', t) };
  for (const [item, [from, to]] of line.spans) {
    const seen = visible[groupOf(item.sport)];
    if (!item.points || t < from || seen < 0.01) continue;
    const p = smooth(ramp(t, from, to));
    const fresh = 1 - smooth(ramp(t, to, to + 0.4));
    const tip = stroke(item, p, 1.5 + 0.9 * fresh, mix(SPORTS[item.sport].color, INK, 0.12 * fresh), seen * quiet * (0.72 + 0.28 * fresh), fresh);
    if (tip && p < 1) dots.push([tip[0], tip[1], seen]);
  }

  if (film.plan.highlight && line.highlight && lit > 0) {
    const [from] = line.highlight;
    const p = smooth(ramp(t, from + 0.3, from + 0.3 + 1.3 * line.pace));
    const { item } = film.plan.highlight;
    const tip = p > 0 ? stroke(item, p, 3.6, SPORTS[item.sport].color, lit, 1) : null;
    if (tip && p < 1) dots.push([tip[0], tip[1], lit]);
  }

  // The hop from one place to the next
  const bow = (a: View, b: View, upTo: number, alpha: number) => {
    const way = geoInterpolate([a.lon, a.lat], [b.lon, b.lat]);
    const p0 = project(a.lat * RAD, a.lon * RAD), p1 = project(b.lat * RAD, b.lon * RAD);
    const lift = Math.min(60, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * 0.16);
    ctx.beginPath();
    let end = p0, pen = false;
    for (let i = 0; i <= 40; i++) {
      const f = (i / 40) * upTo;
      const [lon, lat] = way(f);
      const q = project(lat * RAD, lon * RAD);
      if (!q[2]) { pen = false; continue; }
      end = [q[0], q[1] - lift * Math.sin(f * Math.PI), true];
      if (pen) ctx.lineTo(end[0], end[1]);
      else ctx.moveTo(end[0], end[1]);
      pen = true;
    }
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = rgba(INK, alpha);
    ctx.stroke();
    return end;
  };
  const { stops } = film.plan;
  line.legs.forEach((l, i) => {
    if (i === 0 || i >= stops.length || t < l.from || t > l.to + 0.2 || stops[i].place === stops[i - 1].place) return;
    const f = smooth(ramp(t, l.from + 0.1, l.to - 0.15));
    const a = 1 - smooth(ramp(t, l.to - 0.15, l.to + 0.2));
    const end = bow(l.a, l.b, f, a);
    dots.push([end[0], end[1], a]);
  });

  if (ending > 0) {
    const places = placesOf(film.plan);
    const home = places[places.length - 1];
    for (const s of places) {
      const [x, y, front] = project(s.view.lat * RAD, s.view.lon * RAD);
      if (!front) continue;
      const size = 16 + 4 * Math.sqrt(s.routes);
      const g = ctx.createRadialGradient(x, y, 0, x, y, Math.min(70, size));
      g.addColorStop(0, rgba(mix(ORANGE, INK, 0.45), 0.95 * ending));
      g.addColorStop(0.2, rgba(ORANGE, 0.6 * ending));
      g.addColorStop(1, rgba(ORANGE, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - 70, y - 70, 140, 140);
    }
    for (const s of places) if (s !== home) bow(home.view, s.view, smooth(ramp(t, line.finale + 0.3, line.finale + 1.3)), 0.9 * ending);
    // Names sit above their place, or on whichever other side is still free
    const taken: [number, number, number, number][] = [];
    const label = (name: string, x: number, y: number) => {
      const size = 15;
      ctx.font = font(size, 800);
      const w = ctx.measureText(name).width;
      const spots = [[0, -16], [0, 28], [w / 2 + 16, 5], [-w / 2 - 16, 5], [w / 2 + 16, -22], [-w / 2 - 16, -22]].map(([dx, dy]) => [x + dx, y + dy]);
      const spot = spots.find(([a, b]) =>
        [[a - w / 2, b - 6], [a + w / 2, b - 6]].every(([p, q]) => Math.hypot(p - cx, q - cy) < r - 4) &&
        !taken.some(([l, t, rr, bb]) => a - w / 2 < rr + 5 && a + w / 2 > l - 5 && b - size < bb + 3 && b + 3 > t - 3));
      if (!spot) return;
      const [a, b] = spot;
      taken.push([a - w / 2, b - size, a + w / 2, b + 3]);
      ctx.lineWidth = 4;
      ctx.strokeStyle = rgba(BG, 0.75 * ending);
      ctx.textAlign = 'center';
      ctx.strokeText(name, a, b);
      text(ctx, name, a, b, size, INK, ending, 'center', 800);
    };
    // Home first, so it is never the one left out
    const abroad = film.visited.length > 1;
    const named = new Set<string>();
    for (const s of [...places].reverse()) {
      const name = (abroad ? s.country : s.name).toUpperCase();
      const [x, y, front] = project(s.view.lat * RAD, s.view.lon * RAD);
      if (!name || named.has(name) || !front) continue;
      named.add(name);
      label(name, x, y);
    }
  }

  for (const [x, y, a] of dots) {
    ctx.beginPath();
    ctx.arc(x, y, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = rgba(INK, a);
    ctx.fill();
  }

  const shade = ctx.createRadialGradient(cx, cy, r * 0.82, cx, cy, r);
  shade.addColorStop(0, rgba(BG, 0));
  shade.addColorStop(1, rgba(BG, 0.72));
  ctx.fillStyle = shade;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
}

// ---------- the year around it ----------

function drawDial(ctx: CanvasRenderingContext2D, film: Film, line: Timeline, items: Item[], at: Layout, t: number, lit: number, ending: number) {
  const { cx, cy, r } = at;
  const { year, days } = film.plan;
  const inner = r + 11;
  const spin = (day: number) => ((day / days) * 360 - 90) * RAD;

  ctx.fillStyle = rgba(DIM, 0.42);
  for (let d = 0; d < days; d += 2) {
    ctx.beginPath();
    ctx.arc(cx + Math.cos(spin(d)) * inner, cy + Math.sin(spin(d)) * inner, 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let m = 0; m < 12; m++) {
    const start = (Date.UTC(year, m, 1) - Date.UTC(year, 0, 1)) / 864e5;
    const a = spin(start);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (inner + 24), cy + Math.sin(a) * (inner + 24));
    ctx.lineTo(cx + Math.cos(a) * (inner + 34), cy + Math.sin(a) * (inner + 34));
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(DIM, 0.7);
    ctx.stroke();
    const mid = spin(start + 15);
    ctx.save();
    ctx.translate(cx + Math.cos(mid) * (inner + 31), cy + Math.sin(mid) * (inner + 31));
    // Upright on the lower half as well
    ctx.rotate(mid + (Math.sin(mid) > 0 ? -Math.PI / 2 : Math.PI / 2));
    text(ctx, MONTHS[m], 0, 4, 12, DIM, 0.95, 'center');
    ctx.restore();
  }

  // One bar a day; several activities on a day stack up
  const reach = new Float32Array(days);
  const special = film.plan.highlight?.item.day;
  for (const item of items) {
    const span = line.spans.get(item);
    if (!span || t < span[0]) continue;
    const size = 3 + Math.min(12, Math.sqrt(item.distance / 1000 || item.movingTime / 900) * 1.9);
    const grow = smooth(ramp(t, span[0], span[0] + 0.25));
    const from = inner + 3 + reach[item.day];
    const to = Math.min(inner + 23, from + size * grow);
    reach[item.day] += size + 0.6;
    if (to <= from) continue;
    const warm = Math.max(1 - smooth(ramp(t, span[1] + 0.3, span[1] + 1)), ending);
    let color = mix([205, 205, 212], SPORTS[item.sport].color, warm);
    if (lit > 0) color = mix(color, item.day === special ? ORANGE : [70, 70, 76], lit);
    const a = spin(item.day);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * from, cy + Math.sin(a) * from);
    ctx.lineTo(cx + Math.cos(a) * to, cy + Math.sin(a) * to);
    ctx.lineCap = 'butt';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = rgba(color, 1);
    ctx.stroke();
  }
  ctx.lineCap = 'round';
}

// ---------- who and where ----------

function drawHead(ctx: CanvasRenderingContext2D, film: Film, line: Timeline, profile: Profile, at: Layout, t: number) {
  const { stops, highlight } = film.plan;
  const home = stops[stops.length - 1];
  const where = (name: string, country: string) => [name, country].filter(Boolean).join(', ').toUpperCase();
  const y = at.head;
  let x = 42;
  if (profile.photo) {
    const r = 40, cx = x + r, cy = y;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    const { width: w, height: h } = profile.photo;
    const s = (2 * r) / Math.min(w, h);
    ctx.drawImage(profile.photo, cx - (w * s) / 2, cy - (h * s) / 2, w * s, h * s);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = rgba(ORANGE, 1);
    ctx.stroke();
    x += 2 * r + 20;
  }
  if (profile.name) text(ctx, profile.name.toUpperCase(), x, y - 1, fitted(ctx, profile.name.toUpperCase(), 20, 330 - x), INK, 1, 'left', 800);
  if (home) text(ctx, where(home.name, home.country), x, y + (profile.name ? 21 : 7), 14, DIM);

  const side = (lines: string[], a: number) => {
    lines.forEach((s, i) => text(ctx, s, 678, y - 12 + i * 21, i ? 15 : fitted(ctx, s, 19, 320), i === 0 ? ORANGE : i === 1 ? INK : DIM, a, 'right', i ? 700 : 800));
  };
  const n = film.visited.length;
  const places = placesOf(film.plan).length;
  const summary = [n > 1 ? `${n} COUNTRIES` : `${places} ${places === 1 ? 'PLACE' : 'PLACES'}`, `${film.plan.activeDays} ACTIVE DAYS`];
  if (stops.length) side(summary, Math.max(1 - smooth(ramp(t, 0.4, 0.8)), smooth(ramp(t, line.finale + 0.3, line.finale + 0.7))));
  for (const s of line.stays) {
    const stop = stops[s.stop];
    const a = smooth(ramp(t, s.from - 0.35, s.from)) * (1 - smooth(ramp(t, s.to - 0.05, s.to + 0.25)));
    side([where(stop.name, stop.country), countOf(stop, stops), `${fixed(stop.distance)} KM`], a);
  }
  if (highlight && line.highlight) {
    const [from, to] = line.highlight;
    const { item } = highlight;
    const a = smooth(ramp(t, from, from + 0.35)) * (1 - smooth(ramp(t, to, to + 0.3)));
    side(['HIGHLIGHT OF THE YEAR', `${item.date.getDate()} ${MONTHS[item.date.getMonth()]}`, `${whole(item.elevation)} M UP`], a);
  }
}

/** "12 ROUTES", or what they are when the place is shown in parts */
function countOf(stop: Stop, stops: Stop[]) {
  const n = stop.routes;
  const parts = stops.filter((s) => s.place === stop.place).length > 1;
  if (parts && stop.group === 'bike') return `${n} ${n === 1 ? 'RIDE' : 'RIDES'}`;
  if (parts && stop.items.every((x) => !x.points || x.sport === 'run')) return `${n} ${n === 1 ? 'RUN' : 'RUNS'}`;
  if (parts && stop.items.every((x) => !x.points || x.sport === 'run' || x.sport === 'walk')) return `${n} RUNS & WALKS`;
  return `${n} ${n === 1 ? 'ROUTE' : 'ROUTES'}`;
}

// ---------- the numbers ----------

function drawYear(ctx: CanvasRenderingContext2D, film: Film, line: Timeline, items: Item[], at: Layout, t: number, alpha: number, ending: number) {
  const { plan } = film;
  const y = at.base;
  const sports: Record<Sport, { n: number; m: number }> = {
    run: { n: 0, m: 0 }, bike: { n: 0, m: 0 }, swim: { n: 0, m: 0 }, walk: { n: 0, m: 0 }, other: { n: 0, m: 0 },
  };
  let meters = 0, time = 0, up = 0, count = 0, total = 0;
  let latest: Item | null = null, since = -1;
  for (const item of items) {
    const span = line.spans.get(item)!;
    total += item.distance;
    if (t < span[0]) continue;
    const p = smooth(ramp(t, span[0], span[1]));
    meters += item.distance * p;
    time += item.movingTime * p;
    up += item.elevation * p;
    sports[item.sport].n++;
    sports[item.sport].m += item.distance * p;
    count++;
    if (span[0] >= since) { since = span[0]; latest = item; }
  }

  if (latest) {
    const d = latest.date;
    const what = latest.distance >= 50 ? `${fixed(latest.distance)} KM` : `${Math.round(latest.movingTime / 60)} MIN`;
    const now = `> ${two(d.getDate())}.${two(d.getMonth() + 1)} ${latest.type.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase()} ${what}`;
    text(ctx, now, 42, y - 34, 14, SPORTS[latest.sport].color, alpha * (1 - ending));
  }
  text(ctx, CREDIT, 678, y - 34, 8.5, DIM, 0.85 * alpha, 'right', 500);
  text(ctx, `YEAR IN SPORT ${plan.year}`, 41, y, 32, ORANGE, alpha, 'left', 800);

  const km = fixed(meters);
  const size = fitted(ctx, fixed(total), 92, 520);
  text(ctx, km, 38, y + 78, size, INK, alpha, 'left', 800);
  ctx.font = font(size, 800);
  text(ctx, 'KM', 38 + ctx.measureText(km).width + 14, y + 78, 40, ORANGE, alpha, 'left', 800);

  // Progress, with last year's total as the mark to beat
  const barY = y + 104, x0 = 42, x1 = 678;
  const most = Math.max(total, plan.previous) * 1.06 || 1;
  const xOf = (m: number) => x0 + ((x1 - x0) * m) / most;
  ctx.fillStyle = `rgba(52,52,58,${alpha})`;
  ctx.fillRect(x0, barY, x1 - x0, 5);
  let run = 0;
  for (const s of Object.keys(sports) as Sport[]) {
    ctx.fillStyle = rgba(SPORTS[s].color, alpha);
    ctx.fillRect(xOf(run), barY, xOf(run + sports[s].m) - xOf(run), 5);
    run += sports[s].m;
  }
  if (plan.previous > 0) {
    const x = xOf(plan.previous);
    ctx.fillStyle = rgba(INK, alpha);
    ctx.fillRect(x - 1, barY - 5, 2.5, 15);
    const right = x > 440;
    const flip = x > 285; // room for the comparison beside it
    text(ctx, `${plan.year - 1}: ${fixed(plan.previous)} KM`, flip ? x + 1 : x, barY + 26, 14, DIM, alpha, flip ? 'right' : 'left');
    const diff = total - plan.previous;
    const share = Math.round((Math.abs(diff) / plan.previous) * 100);
    const done = smooth(ramp(meters, total * 0.985, total));
    text(ctx, `${diff >= 0 ? '+' : '−'}${fixed(Math.abs(diff))} KM / ${diff >= 0 ? '+' : '−'}${share}% VS ${plan.year - 1}`, right ? 42 : 678, barY + 26, 14, ORANGE, alpha * done, right ? 'left' : 'right');
  }

  const rows: [Sport, string, string][] = [
    ['run', 'ACTIVITIES', whole(count)], ['bike', 'MOVING TIME', hours(time)],
    ['swim', 'ELEVATION', `${whole(up)} M`], ['walk', 'GYM & OTHER', `${sports.other.n}x`],
  ];
  rows.forEach(([s, name, value], i) => {
    const ry = barY + 58 + i * 29;
    ctx.fillStyle = rgba(SPORTS[s].color, alpha);
    ctx.fillRect(42, ry - 13, 4, 15);
    text(ctx, SPORTS[s].label, 54, ry, 15, DIM, alpha);
    text(ctx, `${sports[s].n}x`, 180, ry, 15, DIM, alpha);
    text(ctx, `${fixed(sports[s].m)} KM`, 342, ry, 16, INK, alpha, 'right');
    text(ctx, name, 378, ry, 15, DIM, alpha);
    text(ctx, value, 678, ry, 16, INK, alpha, 'right');
    ctx.fillStyle = `rgba(46,46,52,${alpha})`;
    ctx.fillRect(42, ry + 8, 300, 1);
    ctx.fillRect(378, ry + 8, 300, 1);
  });
}

/** Digits that spin like an odometer and stop one after another. */
function rolling(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, p: number, alpha: number) {
  ctx.font = font(size, 800);
  ctx.textAlign = 'left';
  const step = ctx.measureText('0').width;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - 4, y - size * 0.8, step * s.length + 8, size * 0.88);
  ctx.clip();
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const stop = smooth(clamp(p * 1.6 - (i / s.length) * 0.6));
    ctx.fillStyle = rgba(mix(ORANGE, INK, 0.35 + 0.65 * stop), alpha);
    if (!/\d/.test(c)) { ctx.fillText(c, x + i * step, y); continue; }
    const v = Number(c) - (1 - stop) * (14 + i * 5);
    const low = Math.floor(v);
    for (const d of [low, low + 1]) ctx.fillText(String(((d % 10) + 10) % 10), x + i * step, y + (d - v) * size);
  }
  ctx.restore();
  return step * s.length;
}

function drawHighlight(ctx: CanvasRenderingContext2D, line: Timeline, item: Item, at: Layout, t: number, alpha: number) {
  const y = at.base;
  const [from] = line.highlight!;
  const p = ramp(t, from + 0.2, from + 0.2 + 1.5 * line.pace);
  const title = titleOf(item).toUpperCase();
  text(ctx, CREDIT, 678, y - 34, 8.5, DIM, 0.85 * alpha, 'right', 500);
  text(ctx, title, 41, y + 4, fitted(ctx, title, 36, 636), ORANGE, alpha, 'left', 800);
  const size = 94;
  let w = rolling(ctx, fixed(item.distance), 38, y + 98, size, p, alpha);
  text(ctx, 'KM', 38 + w + 14, y + 98, 40, ORANGE, alpha, 'left', 800);
  text(ctx, 'DISTANCE', 678, y + 98, 15, DIM, alpha, 'right');
  const h = String(Math.floor(item.movingTime / 3600)), m = two((item.movingTime % 3600) / 60);
  w = rolling(ctx, h, 38, y + 190, size, p, alpha);
  text(ctx, 'H', 38 + w + 8, y + 190, 40, ORANGE, alpha, 'left', 800);
  const next = 38 + w + 44;
  w = rolling(ctx, m, next, y + 190, size, p, alpha);
  text(ctx, 'M', next + w + 8, y + 190, 40, ORANGE, alpha, 'left', 800);
  text(ctx, 'MOVING TIME', 678, y + 190, 15, DIM, alpha, 'right');
  text(ctx, `${whole(item.elevation)} M ELEVATION`, 42, y + 230, 18, INK, alpha);

  // Sparks when the numbers land
  const age = t - (from + 0.1 + 1.5 * line.pace);
  if (age > 0 && age < 1.5) {
    const rand = seeded(11);
    for (let i = 0; i < 90; i++) {
      const a = rand() * Math.PI * 2, v = 60 + rand() * 260, life = 0.7 + rand() * 0.8;
      const px = 60 + rand() * 340 + Math.cos(a) * v * age;
      const py = y + 60 + rand() * 120 + Math.sin(a) * v * age * 0.7 + 150 * age * age;
      const left = 1 - age / life;
      const warm = rand();
      if (left <= 0) continue;
      ctx.fillStyle = rgba(warm > 0.4 ? ORANGE : INK, left * alpha);
      ctx.beginPath();
      ctx.arc(px, py, 1.2 + rand() * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
