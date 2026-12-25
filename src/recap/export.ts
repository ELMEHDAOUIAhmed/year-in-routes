import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, canEncodeVideo } from 'mediabunny';
import type { Show } from './draw';

export const FPS = 30;
export const SIZES = { feed: [1080, 1440], story: [1080, 1920] } as const;
export type SizeName = keyof typeof SIZES;

function stage(size: SizeName) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = SIZES[size];
  return { canvas, ctx: canvas.getContext('2d', { alpha: false })! };
}

export async function renderVideo(
  show: Show, size: SizeName,
  onProgress: (fraction: number) => void, signal: AbortSignal,
): Promise<Blob> {
  const { canvas, ctx } = stage(size);
  const bitrate = 12_000_000;
  if (!(await canEncodeVideo('avc', { width: canvas.width, height: canvas.height, bitrate }))) throw new Error('unsupported');
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const source = new CanvasSource(canvas, { codec: 'avc', bitrate });
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();
  const frames = Math.round(show.duration * FPS);
  for (let f = 0; f < frames; f++) {
    if (signal.aborted) { await output.cancel(); throw signal.reason; }
    show.draw(ctx, ((f + 1) / frames) * show.duration);
    await source.add(f / FPS, 1 / FPS);
    if (f % 6 === 0) {
      onProgress(f / frames);
      await new Promise((r) => setTimeout(r));
    }
  }
  await output.finalize();
  return new Blob([target.buffer!], { type: 'video/mp4' });
}

export function renderImage(show: Show, size: SizeName, t: number): Promise<Blob> {
  const { canvas, ctx } = stage(size);
  show.draw(ctx, t);
  return new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('image'))), 'image/png'));
}
