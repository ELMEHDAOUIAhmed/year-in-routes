import { BufferTarget, Mp4OutputFormat, Output, VideoSample, VideoSampleSource, canEncodeVideo } from 'mediabunny';
import type { Show } from './draw';

export const FPS = 30;
const BITRATE = 12_000_000;
export const SIZES = { feed: [1080, 1440], story: [1080, 1920] } as const;
export type SizeName = keyof typeof SIZES;

/** `readable` keeps the canvas in ordinary memory, for when every frame is read back. */
function stage(size: SizeName, readable = false) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = SIZES[size];
  return { canvas, ctx: canvas.getContext('2d', { alpha: false, willReadFrequently: readable })! };
}

/** Long enough for a slow computer, short enough that nobody stares at a stuck bar */
const STUCK_AFTER = 15000;

/**
 * Makes the MP4 with the browser's own encoder. The one on the graphics card is
 * faster, but on very detailed frames some of them freeze or, worse, save a
 * damaged video without any error. It is only used where there is no other.
 */
export async function renderVideo(
  show: Show, size: SizeName, onProgress: (fraction: number) => void, signal: AbortSignal,
): Promise<Blob> {
  const [width, height] = SIZES[size];
  for (const hardwareAcceleration of ['prefer-software', 'no-preference'] as const) {
    if (await canEncodeVideo('avc', { width, height, bitrate: BITRATE, hardwareAcceleration })) {
      return encode(show, size, hardwareAcceleration, onProgress, signal);
    }
  }
  throw new Error('unsupported');
}

/** Fails instead of waiting forever. */
function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer = 0;
  const limit = new Promise<never>((_, fail) => { timer = window.setTimeout(() => fail(new Error('stuck')), ms); });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

async function encode(
  show: Show, size: SizeName, hardwareAcceleration: HardwareAcceleration,
  onProgress: (fraction: number) => void, signal: AbortSignal,
): Promise<Blob> {
  const { canvas, ctx } = stage(size, true);
  const { width, height } = canvas;
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const source = new VideoSampleSource({ codec: 'avc', bitrate: BITRATE, hardwareAcceleration });
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();
  const frames = Math.round(show.duration * FPS);
  try {
    for (let f = 0; f < frames; f++) {
      if (signal.aborted) throw signal.reason;
      show.draw(ctx, ((f + 1) / frames) * show.duration);
      // Plain pixels, not the canvas itself: turning a canvas full of crossing
      // lines into a video frame can crash the graphics process.
      const pixels = ctx.getImageData(0, 0, width, height).data;
      const sample = new VideoSample(pixels, { format: 'RGBX', codedWidth: width, codedHeight: height, timestamp: f / FPS, duration: 1 / FPS });
      try {
        await within(source.add(sample), STUCK_AFTER);
      } finally { sample.close(); }
      if (f % 6 === 0) {
        onProgress(f / frames);
        await new Promise((r) => setTimeout(r));
      }
    }
    await within(output.finalize(), STUCK_AFTER * 4);
  } catch (e) {
    void output.cancel().catch(() => {}); // not awaited: a stuck encoder may never let go
    throw e;
  }
  return new Blob([target.buffer!], { type: 'video/mp4' });
}

export function renderImage(show: Show, size: SizeName, t: number): Promise<Blob> {
  const { canvas, ctx } = stage(size);
  show.draw(ctx, t);
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('image'))), 'image/png'));
}
