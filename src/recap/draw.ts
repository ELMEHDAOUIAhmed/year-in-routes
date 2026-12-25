import type { ThemeName } from './base';
import type { Recap } from './build';
import { drawFlight } from './flight';
import { drawGlobe } from './globe';
import { drawPile } from './pile';

export type Design = 'globe' | 'flight' | 'pile';

const DESIGNS = { globe: drawGlobe, flight: drawFlight, pile: drawPile };

/** Something that can be previewed and saved: a picture for every moment. */
export interface Show {
  duration: number;
  draw: (ctx: CanvasRenderingContext2D, t: number) => void;
}

/** Paints the frame for time `t`. The same `t` always gives the same picture. */
export function drawFrame(ctx: CanvasRenderingContext2D, recap: Recap, t: number, theme: ThemeName, design: Design) {
  DESIGNS[design](ctx, recap, t, theme);
}
