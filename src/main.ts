import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/jetbrains-mono';
import './style.css';
import { importFiles } from './data/import';
import { sampleYears } from './data/sample';
import type { Activity } from './data/types';
import type { Profile } from './map/build';
import { effort } from './map/plan';
import { DURATION, loadFonts, type ThemeName } from './recap/base';
import { buildRecap, MONTHS } from './recap/build';
import { drawFrame, type Design, type Show } from './recap/draw';
import { renderImage, renderVideo, SIZES, type SizeName } from './recap/export';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
const ctx = canvas.getContext('2d', { alpha: false })!;
const seek = $<HTMLInputElement>('seek');
const playButton = $<HTMLButtonElement>('play');
const yearSelect = $<HTMLSelectElement>('year');
const saveVideo = $<HTMLButtonElement>('save-video');
const saveImage = $<HTMLButtonElement>('save-image');
const progress = $<HTMLProgressElement>('load');
const status = $('status');
const drop = $('drop');

const HOLD = 2; // seconds the last frame stays before the preview loops

let activities: Activity[] = sampleYears(new Date().getFullYear());
type Mode = 'routes' | 'map';
let mode: Mode = 'routes';
let types = new Set<string>();
/** Which activity types were ticked, for each section and year */
const picked = new Map<string, Set<string>>();
let show: Show | null = null;
/** Makes the show at a length in seconds; 0 keeps the original pace */
let stage: ((seconds: number) => Show) | null = null;
const lengths: Record<Mode, number> = { routes: 0, map: 45 };
const profile: Profile = { name: localStorage.getItem('film-name') ?? '', photo: null };
let theme: ThemeName = 'light';
let size: SizeName = 'feed';
let design: Design = 'globe';
let separate = true; // keep runs and rides apart in the map film
let t = 0;
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let job = 0; // bumps on every rebuild, so that an older one stops
let recording: AbortController | null = null;

// ---------- preview ----------

let dirty = true;
let last = performance.now();

function resize() {
  const w = Math.min(SIZES[size][0], Math.round(canvas.clientWidth * devicePixelRatio)) || 720;
  const h = Math.round((w * SIZES[size][1]) / SIZES[size][0]);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    dirty = true;
  }
}

function tick(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (playing && !recording) {
    t += dt;
    if (t > (show?.duration ?? DURATION) + HOLD) t = 0;
    dirty = true;
  }
  if (dirty && show) {
    const shown = Math.min(t, show.duration);
    show.draw(ctx, shown);
    seek.value = String(shown);
    const s = Math.floor(shown + 0.001);
    $('clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    dirty = false;
  }
  requestAnimationFrame(tick);
}

function setPlaying(on: boolean) {
  playing = on;
  playButton.setAttribute('aria-label', on ? 'Pause' : 'Play');
  playButton.innerHTML = on
    ? '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3 2h4v14H3zM11 2h4v14h-4z"/></svg>'
    : '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 1.5v15l12-7.5z"/></svg>';
}

playButton.onclick = () => {
  if (!playing && t >= (show?.duration ?? DURATION)) t = 0;
  setPlaying(!playing);
};
seek.oninput = () => {
  setPlaying(false);
  t = Number(seek.value);
  dirty = true;
};
new ResizeObserver(resize).observe(canvas);

// ---------- choosing what goes in ----------

const isRun = (type: string) => /run/i.test(type);
const inYear = () => activities.filter((a) => a.date.getFullYear() === Number(yearSelect.value));

function showYears() {
  const years = [...new Set(activities.map((a) => a.date.getFullYear()))].sort((a, b) => b - a);
  yearSelect.replaceChildren(...years.map((y) => new Option(String(y), String(y))));
}

function showTypes() {
  const counts = new Map<string, number>();
  const key = `${mode} ${yearSelect.value}`;
  for (const a of inYear()) counts.set(a.type, (counts.get(a.type) ?? 0) + 1);
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  const runs = sorted.filter(([type]) => isRun(type));
  // The routes section starts with runs, the film with everything
  types = picked.get(key) ?? new Set((mode === 'routes' && runs.length ? runs : sorted).map(([type]) => type));
  picked.set(key, types);
  $('types').replaceChildren(
    ...sorted.map(([type, count]) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = types.has(type);
      input.onchange = () => {
        if (input.checked) types.add(type);
        else types.delete(type);
        void rebuild();
      };
      const span = document.createElement('span');
      const small = document.createElement('small');
      small.textContent = String(count);
      span.append(type, small);
      label.append(input, span);
      return label;
    }),
  );
}

function showHighlights() {
  const select = $<HTMLSelectElement>('highlight');
  const before = select.value;
  const best = inYear().filter((a) => a.loadTrack && types.has(a.type)).sort((a, b) => effort(b) - effort(a)).slice(0, 25);
  select.replaceChildren(
    new Option('Biggest effort', ''),
    ...best.map((a) => new Option(`${a.date.getDate()} ${MONTHS[a.date.getMonth()]}, ${a.name || a.type}, ${(a.distance / 1000).toFixed(1)} km`, a.id)),
  );
  if (best.some((a) => a.id === before)) select.value = before;
}

function setBusy(on: boolean) {
  saveVideo.disabled = saveImage.disabled = on;
}

/** Prepares what the current section shows. Returns a note for the status line, or null if a newer rebuild took over. */
async function rebuild(): Promise<string | null> {
  const mine = ++job;
  recording?.abort();
  setBusy(true);
  progress.hidden = false;
  progress.value = 0;
  const year = Number(yearSelect.value);
  const chosen = inYear().filter((a) => types.has(a.type));
  const stale = () => mine !== job;
  let unreadable = 0, missing = 0;
  if (mode === 'map') {
    showHighlights();
    // Last year counts every sport except the ones unticked here
    const off = new Set(inYear().filter((a) => !types.has(a.type)).map((a) => a.type));
    const before = activities.filter((a) => a.date.getFullYear() === year - 1 && !off.has(a.type)).reduce((m, a) => m + a.distance, 0);
    // The map library is large, so it loads only when this section is opened
    const [{ buildFilm }, { makeFilm }] = await Promise.all([import('./map/build'), import('./map/film')]);
    if (stale()) return null;
    const built = await buildFilm(year, chosen, before, $<HTMLSelectElement>('highlight').value, (f) => { if (!stale()) progress.value = f; }, stale, separate);
    if (!built || stale()) return null;
    stage = (seconds) => makeFilm(built.film, () => profile, seconds);
    ({ unreadable, missingMaps: missing } = built);
  } else {
    const built = await buildRecap(year, chosen, (done, total) => { if (!stale()) progress.value = total ? done / total : 0; }, stale);
    if (!built || stale()) return null;
    const { recap } = built;
    stage = (seconds) => {
      const duration = seconds || DURATION;
      return { duration, draw: (on, at) => drawFrame(on, recap, (at * DURATION) / duration, theme, design) };
    };
    unreadable = built.unreadable;
  }
  applyLength();
  progress.hidden = true;
  setBusy(!chosen.length);
  if (playing) t = 0;
  dirty = true;
  $('map-status').textContent = missing ? 'Some maps could not be loaded. Check your connection, then switch sections to try again.' : '';
  return unreadable ? ` ${unreadable} ${unreadable === 1 ? 'file' : 'files'} could not be read, so ${unreadable === 1 ? 'its route is' : 'their routes are'} missing.` : '';
}

/** Puts the prepared show at the chosen length, keeping the place it was at. */
function applyLength() {
  if (!stage) return;
  const place = show ? Math.min(1, t / show.duration) : 1;
  show = stage(lengths[mode]);
  t = place * show.duration;
  seek.max = String(show.duration);
  $<HTMLSelectElement>('length').options[0].text = `Original (${Math.round(stage(0).duration)} seconds)`;
  dirty = true;
}

function setMode(next: Mode) {
  mode = next;
  $<HTMLSelectElement>('length').value = String(lengths[mode]);
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  for (const el of document.querySelectorAll<HTMLElement>('[data-for]')) el.hidden = el.dataset.for !== mode;
  document.documentElement.dataset.theme = mode === 'map' ? 'dark' : theme;
  showTypes();
}

async function load(files: File[]) {
  if (!files.length) return;
  drop.classList.remove('bad');
  status.textContent = 'Reading your files…';
  progress.hidden = false;
  progress.value = 0;
  try {
    const result = await importFiles(files, (done, total) => (progress.value = done / total));
    activities = result.activities;
    showYears();
    showTypes();
    const note = await rebuild();
    if (note === null) return;
    const left = result.unreadable;
    const n = activities.length;
    $('drop-title').textContent = 'Your activities are loaded';
    status.textContent =
      `${n.toLocaleString('en-US')} ${n === 1 ? 'activity' : 'activities'} found.` +
      note + (left ? ` ${left} more had no usable date and ${left === 1 ? 'was' : 'were'} left out.` : '') +
      ' Drop another file to replace them.';
  } catch (e) {
    console.error(e);
    progress.hidden = true;
    drop.classList.add('bad');
    status.textContent =
      e instanceof Error && e.message === 'empty'
        ? 'No activities found in there. Choose the ZIP that Strava emailed you, or GPX, TCX and FIT files.'
        : 'That file could not be opened. If it is the export ZIP, download it again from Strava’s email.';
  }
}

const fileInput = $<HTMLInputElement>('files');
fileInput.onchange = () => {
  void load([...(fileInput.files ?? [])]);
  fileInput.value = '';
};
addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  void load([...(e.dataTransfer?.files ?? [])]);
});
yearSelect.onchange = () => { showTypes(); void rebuild(); };
$('highlight').onchange = () => void rebuild();
$('length').onchange = () => {
  recording?.abort();
  lengths[mode] = Number($<HTMLSelectElement>('length').value);
  applyLength();
};

for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
  b.onclick = () => {
    // The film was designed for tall screens, so start it that way
    if (b.dataset.mode === 'map' && !picked.has(`map ${yearSelect.value}`)) document.querySelector<HTMLInputElement>('input[value=story]')!.click();
    setMode(b.dataset.mode as Mode);
    void rebuild();
  };
}

const nameInput = $<HTMLInputElement>('name');
nameInput.value = profile.name;
nameInput.oninput = () => {
  profile.name = nameInput.value.trim();
  localStorage.setItem('film-name', profile.name);
  dirty = true;
};
const photoInput = $<HTMLInputElement>('photo');
photoInput.onchange = async () => {
  const file = photoInput.files?.[0];
  photoInput.value = '';
  if (!file) return;
  try {
    profile.photo = await createImageBitmap(file);
    $('photo-clear').hidden = false;
    $('map-status').textContent = '';
  } catch {
    $('map-status').textContent = 'That photo could not be opened. Try a JPG or PNG.';
  }
  dirty = true;
};
$('photo-clear').onclick = () => {
  profile.photo = null;
  $('photo-clear').hidden = true;
  dirty = true;
};

for (const input of document.querySelectorAll<HTMLInputElement>('input[type=radio]')) {
  input.onchange = () => {
    if (input.name === 'theme') {
      theme = input.value as ThemeName;
      document.documentElement.dataset.theme = theme;
    } else if (input.name === 'mix') {
      separate = input.value === 'separate';
      void rebuild();
    } else if (input.name === 'design') {
      design = input.value as Design;
      if (playing) t = 0;
    } else {
      size = input.value as SizeName;
      canvas.style.setProperty('--ratio', String(SIZES[size][0] / SIZES[size][1]));
      resize();
    }
    dirty = true;
  };
}

// ---------- saving ----------

function download(blob: Blob, ext: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = mode === 'map' ? `year-in-sport-${yearSelect.value}-${size}.${ext}` : `routes-${yearSelect.value}-${design}-${size}-${theme}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

const saveStatus = $('save-status');

saveVideo.onclick = async () => {
  if (recording) return recording.abort();
  if (!show) return;
  const control = (recording = new AbortController());
  saveImage.disabled = true;
  saveStatus.textContent = '';
  saveVideo.textContent = 'Cancel, 0%';
  try {
    const blob = await renderVideo(show, size, (f) => (saveVideo.textContent = `Cancel, ${Math.round(f * 100)}%`), control.signal);
    download(blob, 'mp4');
    saveStatus.textContent = `Video saved to your downloads, ${(blob.size / 1e6).toFixed(1)} MB.`;
  } catch (e) {
    if (!control.signal.aborted) {
      console.error(e);
      saveStatus.textContent =
        e instanceof Error && e.message === 'unsupported'
          ? 'This browser cannot make MP4 files. Open the page in Chrome or Edge.'
          : 'The video could not be saved. Close other heavy tabs and try again.';
    }
  } finally {
    recording = null;
    saveVideo.textContent = 'Save video';
    if (!saveVideo.disabled) saveImage.disabled = false;
  }
};

saveImage.onclick = async () => {
  if (show) download(await renderImage(show, size, Math.min(t, show.duration)), 'png');
};

// ---------- start ----------

setPlaying(playing);
if (!playing) t = DURATION;
showYears();
setMode(mode);
await Promise.all([loadFonts(), rebuild()]);
resize();
requestAnimationFrame(tick);
