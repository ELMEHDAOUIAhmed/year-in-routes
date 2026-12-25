// Makes src/data/sample-routes.json: an invented year of sport on real streets.
// Routes come from the public OpenStreetMap routing service, one request a second.
// Nobody ran these. Run it only to change the sample: node scripts/make-sample.mjs
import { writeFileSync } from 'node:fs';

let seed = 20;
const rand = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(rand() * list.length)];
const day = (m, d) => Math.round((Date.UTC(2026, m - 1, d) - Date.UTC(2026, 0, 1)) / 864e5) + 1;

// Start points with the bearings (degrees from north) that stay on land
const LISBON = [
  { at: [38.7223, -9.1393], from: -80, to: 60 }, { at: [38.7285, -9.184], from: -60, to: 60 },
  { at: [38.6985, -9.206], from: -60, to: 50 }, { at: [38.765, -9.098], from: -100, to: -10 },
  { at: [38.7369, -9.1427], from: -120, to: 120 }, { at: [38.752, -9.17], from: -120, to: 120 },
];
const BARCELONA = [{ at: [41.3925, 2.1649], from: -80, to: 30 }, { at: [41.4036, 2.1744], from: -90, to: 40 }];
const NEW_YORK = [{ at: [40.7681, -73.9819], from: 10, to: 50 }, { at: [40.7794, -73.9632], from: -20, to: 40 }];
const CHAMONIX = [{ at: [45.9237, 6.8694], from: 20, to: 70 }];

const wanted = [];
const add = (d, type, km, place, name = '') => wanted.push({ day: d, type, km, start: pick(place), name });
for (let d = 3; d < 358; d += 3 + Math.floor(rand() * 5)) {
  if ((d > day(3, 10) && d < day(3, 20)) || (d > day(6, 4) && d < day(6, 14)) || (d > day(8, 24) && d < day(9, 2))) continue;
  const r = rand();
  if (r < 0.62) add(d, 'Run', 5 + rand() * 9 + (rand() < 0.15 ? 9 : 0), LISBON);
  else if (r < 0.86) add(d, 'Ride', 18 + rand() * 26, LISBON);
  else add(d, 'Walk', 3 + rand() * 4, LISBON);
}
for (const [m, d, type, km] of [[3, 12, 'Run', 8], [3, 14, 'Run', 11], [3, 15, 'Walk', 6], [3, 17, 'Run', 7]]) add(day(m, d), type, km, BARCELONA);
for (const [m, d, type, km] of [[6, 6, 'Run', 9], [6, 8, 'Run', 12], [6, 9, 'Walk', 5], [6, 11, 'Run', 8]]) add(day(m, d), type, km, NEW_YORK);
add(day(8, 26), 'Hike', 9, CHAMONIX);
wanted.push({ day: day(8, 29), type: 'TrailRun', km: 40, name: 'Valley Ridge Ultra', via: [[45.9237, 6.8694], [45.9672, 6.8895], [45.9825, 6.9275], [46.0205, 6.9205], [45.9855, 6.885], [45.945, 6.835], [45.9237, 6.8694]] });
wanted.sort((a, b) => a.day - b.day);

const RAD = Math.PI / 180;
function loop({ at, from, to }, km) {
  const r = km / 1.3 / (2 * Math.PI);
  const b = (from + rand() * (to - from)) * RAD;
  const c = [at[0] + (r * Math.cos(b)) / 111.2, at[1] + (r * Math.sin(b)) / (111.2 * Math.cos(at[0] * RAD))];
  const turn = rand() < 0.5 ? 1 : -1;
  return [0, 1, 2, 3, 4].map((i) => {
    if (i % 4 === 0) return at;
    const a = b + Math.PI + turn * (i / 4) * 2 * Math.PI;
    return [c[0] + (r * Math.cos(a)) / 111.2, c[1] + (r * Math.sin(a)) / (111.2 * Math.cos(at[0] * RAD))];
  });
}

/** Keeps the points that matter for the shape, to about 5 metres. */
function simplify(p) {
  const k = Math.cos(p[0][0] * RAD);
  const keep = new Set([0, p.length - 1]);
  const stack = [[0, p.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const dx = (p[b][1] - p[a][1]) * k, dy = p[b][0] - p[a][0], l = Math.hypot(dx, dy);
    let far = 0, at = 0;
    for (let i = a + 1; i < b; i++) {
      const x = (p[i][1] - p[a][1]) * k, y = p[i][0] - p[a][0];
      const d = l ? Math.abs(x * dy - y * dx) / l : Math.hypot(x, y);
      if (d > far) { far = d; at = i; }
    }
    if (far > 5 / 111200) { keep.add(at); stack.push([a, at], [at, b]); }
  }
  return p.filter((_, i) => keep.has(i));
}

const out = [];
for (const w of wanted) {
  const kind = w.type === 'Ride' ? 'bike' : 'foot';
  const via = w.via ?? loop(w.start, w.km);
  await new Promise((r) => setTimeout(r, 1050));
  const url = `https://routing.openstreetmap.de/routed-${kind}/route/v1/${kind}/${via.map(([a, o]) => `${o.toFixed(5)},${a.toFixed(5)}`).join(';')}?overview=full&geometries=geojson&continue_straight=true`;
  const res = await fetch(url, { headers: { 'User-Agent': 'year-in-routes-sample' } });
  const route = res.ok ? (await res.json()).routes?.[0] : null;
  if (!route) { console.log('skipped', w.type, w.day, res.status); continue; }
  const points = simplify(route.geometry.coordinates.map(([o, a]) => [a, o]));
  const km = route.distance / 1000;
  const pace = { Ride: 175, Walk: 720, Hike: 960, TrailRun: 560, Run: 325 }[w.type] * (0.92 + rand() * 0.18);
  const climb = { Ride: 9, Walk: 8, Hike: 75, TrailRun: 62, Run: 9 }[w.type] * (0.6 + rand() * 0.9);
  // Differences in 1e-5 degrees, which keeps the file small
  let a = 0, o = 0;
  const path = points.flatMap(([x, y]) => {
    const X = Math.round(x * 1e5), Y = Math.round(y * 1e5);
    const d = [X - a, Y - o];
    a = X; o = Y;
    return d;
  });
  out.push({ day: w.day, type: w.type, name: w.name, m: Math.round(route.distance), s: Math.round(km * pace), up: Math.round(km * climb), path });
}
writeFileSync(new URL('../src/data/sample-routes.json', import.meta.url), JSON.stringify(out).replace(/\},\{/g, '},\n{') + '\n');
const sum = {};
for (const x of out) sum[x.type] = [(sum[x.type]?.[0] ?? 0) + 1, Math.round((sum[x.type]?.[1] ?? 0) + x.m / 1000)];
console.log(out.length, 'routes', sum);
