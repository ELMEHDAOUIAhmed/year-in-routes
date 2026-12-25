import { climb, haversine, validPoint } from './geo';
import type { LatLon, Track } from './types';

const text = (xml: string, tag: string) =>
  xml.match(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>\\s*([^<]*?)\\s*</`))?.[1] ?? null;

const attr = (s: string, name: string) =>
  parseFloat(s.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`))?.[1] ?? '');

function build(raw: { lat: number; lon: number; ele: number; time: number }[], sport: string | null): Track {
  const pts = raw.filter((p) => validPoint(p.lat, p.lon));
  let distance = 0;
  let moving = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = haversine([pts[i - 1].lat, pts[i - 1].lon], [pts[i].lat, pts[i].lon]);
    const dt = (pts[i].time - pts[i - 1].time) / 1000;
    distance += d;
    if (dt > 0 && dt < 600 && d / dt > 0.4) moving += dt;
  }
  const time = raw.find((p) => Number.isFinite(p.time))?.time;
  return {
    points: pts.map((p): LatLon => [p.lat, p.lon]),
    start: time === undefined ? null : new Date(time),
    sport,
    distance,
    movingTime: moving,
    elevation: climb(pts.map((p) => p.ele).filter(Number.isFinite)),
  };
}

// Regular expressions rather than DOMParser: a year holds hundreds of files with
// thousands of points each, and these two formats are flat and machine-written.
export function parseGpx(xml: string): Track {
  const raw = [];
  for (const m of xml.matchAll(/<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/g)) {
    const body = m[2] ?? '';
    raw.push({
      lat: attr(m[1], 'lat'), lon: attr(m[1], 'lon'),
      ele: parseFloat(text(body, 'ele') ?? ''), time: Date.parse(text(body, 'time') ?? ''),
    });
  }
  const trk = xml.match(/<trk>([\s\S]*?)<trkseg/)?.[1] ?? '';
  return build(raw, text(trk, 'type'));
}

export function parseTcx(xml: string): Track {
  const raw = [];
  for (const m of xml.matchAll(/<Trackpoint\b[^>]*>([\s\S]*?)<\/Trackpoint>/g)) {
    raw.push({
      lat: parseFloat(text(m[1], 'LatitudeDegrees') ?? ''), lon: parseFloat(text(m[1], 'LongitudeDegrees') ?? ''),
      ele: parseFloat(text(m[1], 'AltitudeMeters') ?? ''), time: Date.parse(text(m[1], 'Time') ?? ''),
    });
  }
  const track = build(raw, xml.match(/<Activity\b[^>]*Sport\s*=\s*["']([^"']+)/)?.[1] ?? null);
  // Laps carry the watch's own distance, which also covers treadmill runs.
  if (!track.distance) {
    for (const m of xml.matchAll(/<Lap\b[^>]*>([\s\S]*?)<Track>/g)) {
      track.distance += parseFloat(text(m[1], 'DistanceMeters') ?? '') || 0;
      track.movingTime += parseFloat(text(m[1], 'TotalTimeSeconds') ?? '') || 0;
    }
  }
  return track;
}
