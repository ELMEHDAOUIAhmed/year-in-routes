export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export interface CsvActivity {
  id: string;
  name: string;
  type: string;
  date: Date | null;
  distance: number;
  movingTime: number;
  elevation: number;
  filename: string;
}

const num = (s: string | undefined) => {
  const n = parseFloat((s ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** Strava writes activity dates in UTC without saying so. */
export function parseStravaDate(s: string): Date | null {
  const d = new Date(`${s.trim()} UTC`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Reads Strava's activities.csv. Returns null when the headers are not the
 * English ones (they follow the account language), so the caller can fall back
 * to the GPS files themselves.
 */
export function readActivitiesCsv(text: string): CsvActivity[] | null {
  const [header, ...rows] = parseCsv(text);
  if (!header) return null;
  const names = header.map((h) => h.trim().toLowerCase());
  const first = (n: string) => names.indexOf(n);
  const last = (n: string) => names.lastIndexOf(n);
  const col = {
    id: first('activity id'), date: first('activity date'), name: first('activity name'),
    type: first('activity type'), file: first('filename'),
    // "Distance" and "Elapsed Time" appear twice: a rounded one, then the exact one in metres.
    distance: last('distance'), moving: last('moving time'), elapsed: last('elapsed time'),
    elevation: first('elevation gain'),
  };
  if (col.id < 0 || col.date < 0 || col.type < 0 || col.file < 0 || col.distance < 0) return null;
  const exact = first('distance') !== col.distance;
  return rows
    .filter((r) => r.length > col.file && r[col.id].trim())
    .map((r) => ({
      id: r[col.id].trim(),
      name: r[col.name] ?? '',
      type: r[col.type].trim() || 'Workout',
      date: parseStravaDate(r[col.date]),
      distance: exact && r[col.distance]?.trim() ? num(r[col.distance]) : num(r[first('distance')]) * 1000,
      movingTime: num(r[col.moving]) || num(r[col.elapsed]),
      elevation: num(r[col.elevation]),
      filename: r[col.file].trim(),
    }));
}
