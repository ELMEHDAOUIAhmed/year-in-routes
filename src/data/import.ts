import { BlobReader, TextWriter, Uint8ArrayWriter, ZipReader } from '@zip.js/zip.js';
import { readActivitiesCsv } from './csv';
import { parseFit } from './fit';
import type { Activity, Track } from './types';
import { parseGpx, parseTcx } from './xml';

/** One file, whether it sits inside the export ZIP or was dropped on its own. */
interface Source {
  path: string;
  bytes: () => Promise<Uint8Array>;
  text: () => Promise<string>;
}

export interface ImportResult {
  activities: Activity[];
  unreadable: number;
}

const TRACK_FILE = /\.(gpx|tcx|fit)(\.gz)?$/i;
const basename = (p: string) => p.slice(p.lastIndexOf('/') + 1);

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readTrack(src: Source): Promise<Track> {
  const kind = src.path.match(TRACK_FILE)?.[1].toLowerCase();
  let bytes = await src.bytes();
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzip(bytes);
  if (kind === 'fit') return parseFit(bytes);
  const xml = new TextDecoder().decode(bytes);
  return kind === 'tcx' ? parseTcx(xml) : parseGpx(xml);
}

async function listSources(files: File[]): Promise<Source[]> {
  const out: Source[] = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      // Reads the ZIP's index only; photos and other years are never unpacked.
      const entries = await new ZipReader(new BlobReader(file)).getEntries();
      for (const e of entries) {
        if (e.directory) continue;
        out.push({
          path: e.filename,
          bytes: () => e.getData!(new Uint8ArrayWriter()),
          text: () => e.getData!(new TextWriter()),
        });
      }
    } else {
      out.push({
        path: file.name,
        bytes: async () => new Uint8Array(await file.arrayBuffer()),
        text: () => file.text(),
      });
    }
  }
  return out;
}

const tidySport = (s: string | null) => {
  if (!s) return 'Run';
  if (/^(run|running|9)$/i.test(s)) return 'Run';
  if (/^(bik|cycl|ride)/i.test(s)) return 'Ride';
  const t = s.replace(/_/g, ' ');
  return t[0].toUpperCase() + t.slice(1);
};

export async function importFiles(
  files: File[],
  onProgress: (done: number, total: number) => void = () => {},
): Promise<ImportResult> {
  const sources = await listSources(files);
  const tracks = sources.filter((s) => TRACK_FILE.test(s.path) && !s.path.startsWith('__MACOSX'));
  const csv = sources.find((s) => basename(s.path).toLowerCase() === 'activities.csv');
  const listed = csv ? readActivitiesCsv(await csv.text()) : null;
  if (!listed?.length && !tracks.length) throw new Error('empty');

  const byName = new Map(tracks.map((t) => [basename(t.path), t]));
  const activities: Activity[] = [];
  let unreadable = 0;

  if (listed?.length) {
    for (const row of listed) {
      const src = row.filename ? byName.get(basename(row.filename)) : undefined;
      let date = row.date;
      if (!date && src) date = await readTrack(src).then((t) => t.start, () => null);
      if (!date) { unreadable++; continue; }
      const { filename: _, ...rest } = row;
      activities.push({ ...rest, date, loadTrack: src ? () => readTrack(src) : null });
    }
  } else {
    // No usable list, so every file has to be opened to learn its date and sport.
    for (const [i, src] of tracks.entries()) {
      onProgress(i, tracks.length);
      if (i % 5 === 0) await new Promise((r) => setTimeout(r));
      try {
        const t = await readTrack(src);
        if (!t.start) { unreadable++; continue; }
        activities.push({
          id: basename(src.path).replace(TRACK_FILE, ''), name: '', type: tidySport(t.sport), date: t.start,
          distance: t.distance, movingTime: t.movingTime, elevation: t.elevation,
          loadTrack: () => readTrack(src),
        });
      } catch { unreadable++; }
    }
  }
  if (!activities.length) throw new Error('empty');
  activities.sort((a, b) => a.date.getTime() - b.date.getTime());
  return { activities, unreadable };
}
