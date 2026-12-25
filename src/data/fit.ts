import { climb, haversine, validPoint } from './geo';
import type { LatLon, Track } from './types';

// A small FIT reader: only the fields the recap needs, so that a year of files loads fast.
const SESSION = 18;
const RECORD = 20;
const FIT_EPOCH = 631065600; // seconds from 1970 to 1989-12-31
const SEMICIRCLE = 180 / 2 ** 31;
const SPORTS: Record<number, string> = {
  1: 'Run', 2: 'Ride', 5: 'Swim', 11: 'Walk', 12: 'Nordic Ski', 13: 'Alpine Ski', 15: 'Rowing', 17: 'Hike',
};

interface Definition {
  global: number;
  little: boolean;
  fields: { num: number; size: number; base: number }[];
  size: number;
}

function readField(v: DataView, at: number, size: number, base: number, little: boolean): number | null {
  const kind = base & 0x1f;
  let n: number;
  if (kind === 0 || kind === 2 || kind === 10 || kind === 13) { // enum, uint8, uint8z, byte
    n = v.getUint8(at);
    return n === 0xff ? null : n;
  }
  if (kind === 3 && size >= 2) { n = v.getInt16(at, little); return n === 0x7fff ? null : n; }
  if ((kind === 4 || kind === 11) && size >= 2) { n = v.getUint16(at, little); return n === 0xffff ? null : n; }
  if (kind === 5 && size >= 4) { n = v.getInt32(at, little); return n === 0x7fffffff ? null : n; }
  if ((kind === 6 || kind === 12) && size >= 4) { n = v.getUint32(at, little); return n === 0xffffffff ? null : n; }
  return null;
}

export function parseFit(bytes: Uint8Array): Track {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 14 || String.fromCharCode(...bytes.subarray(8, 12)) !== '.FIT') throw new Error('Not a FIT file');
  let at = v.getUint8(0);
  const end = Math.min(bytes.length, at + v.getUint32(4, true));
  const defs: (Definition | undefined)[] = [];

  const points: LatLon[] = [];
  const elevations: number[] = [];
  let start: number | null = null;
  let sport: string | null = null;
  let gps = 0, recorded = 0, moving = 0, previous = NaN, clock = 0;
  const session = { distance: 0, time: 0, ascent: 0 };

  while (at < end) {
    const head = v.getUint8(at++);
    const compressed = (head & 0x80) !== 0;
    const local = compressed ? (head >> 5) & 3 : head & 15;

    if (!compressed && head & 0x40) {
      if (at + 5 > end) break;
      const little = v.getUint8(at + 1) === 0;
      const def: Definition = { global: v.getUint16(at + 2, little), little, fields: [], size: 0 };
      const count = v.getUint8(at + 4);
      at += 5;
      if (at + count * 3 > end) break;
      for (let i = 0; i < count; i++, at += 3) {
        const size = v.getUint8(at + 1);
        def.fields.push({ num: v.getUint8(at), size, base: v.getUint8(at + 2) });
        def.size += size;
      }
      if (head & 0x20) {
        const dev = v.getUint8(at++);
        for (let i = 0; i < dev; i++, at += 3) def.size += v.getUint8(at + 1);
      }
      defs[local] = def;
      continue;
    }

    const def = defs[local];
    if (!def) throw new Error('Damaged FIT file');
    if (at + def.size > end) break; // cut-off recording: keep what we have
    if (compressed) clock += ((head & 31) - (clock & 31)) & 31;

    const f: Record<number, number | null> = {};
    let p = at;
    for (const field of def.fields) {
      if (def.global === RECORD || def.global === SESSION || field.num === 253)
        f[field.num] = readField(v, p, field.size, field.base, def.little);
      p += field.size;
    }
    at += def.size;
    if (f[253] != null) clock = f[253];

    if (def.global === RECORD) {
      if (clock && start === null) start = clock;
      const lat = (f[0] ?? NaN) * SEMICIRCLE;
      const lon = (f[1] ?? NaN) * SEMICIRCLE;
      if (validPoint(lat, lon)) {
        if (points.length) {
          const d = haversine(points[points.length - 1], [lat, lon]);
          const dt = clock - previous;
          gps += d;
          if (dt > 0 && dt < 600 && d / dt > 0.4) moving += dt;
        }
        points.push([lat, lon]);
        previous = clock;
      }
      if (f[5] != null) recorded = Math.max(recorded, f[5] / 100);
      const altitude = f[78] ?? f[2];
      if (altitude != null) elevations.push(altitude / 5 - 500);
    } else if (def.global === SESSION) {
      if (f[2] != null) start = start === null ? f[2] : Math.min(start, f[2]);
      if (f[5] != null) sport ??= SPORTS[f[5]] ?? 'Workout';
      session.distance += (f[9] ?? 0) / 100;
      session.time += (f[8] ?? 0) / 1000;
      session.ascent += f[22] ?? 0;
    }
  }

  return {
    points,
    start: start === null ? null : new Date((start + FIT_EPOCH) * 1000),
    sport,
    distance: session.distance || recorded || gps,
    movingTime: session.time || moving,
    elevation: session.ascent || climb(elevations),
  };
}
