// Makes examples/fake-strava-export.zip from the invented sample routes, laid out like Strava's export.
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter, TextReader } from '@zip.js/zip.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const routes = JSON.parse(readFileSync(new URL('../src/data/sample-routes.json', import.meta.url)));
const zip = new ZipWriter(new Uint8ArrayWriter());
const date = new Date('2026-01-01T00:00:00Z');
const rows = ['Activity ID,Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Filename,Moving Time,Distance,Elevation Gain'];
for (const [i, r] of routes.entries()) {
  const id = 1000 + i;
  const start = Date.UTC(2026, 0, r.day, 8);
  const file = `activities/${id}.gpx.gz`;
  let a = 0, o = 0;
  const n = r.path.length / 2;
  const points = Array.from({ length: n }, (_, k) => {
    a += r.path[k * 2];
    o += r.path[k * 2 + 1];
    return `<trkpt lat="${a / 1e5}" lon="${o / 1e5}"><time>${new Date(start + (r.s * 1000 * k) / (n - 1)).toISOString()}</time></trkpt>`;
  });
  const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="year-in-routes fake data"><trk><type>${r.type}</type><trkseg>${points.join('')}</trkseg></trk></gpx>`;
  await zip.add(file, new Uint8ArrayReader(new Uint8Array(gzipSync(gpx))), { level: 0, lastModDate: date });
  const when = new Date(start).toLocaleString('en-US', { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'medium' }).replace(/\u202f/g, ' ');
  rows.push([id, `"${when}"`, `"${r.name || `Morning ${r.type}`}"`, r.type, r.s, (r.m / 1000).toFixed(2), file, r.s, r.m, r.up].join(','));
}
await zip.add('activities.csv', new TextReader(rows.join('\n')), { lastModDate: date });
writeFileSync(new URL('../examples/fake-strava-export.zip', import.meta.url), await zip.close());
