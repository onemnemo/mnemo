/** The arithmetic of an image resize drag and the grips' key steps, in stored pixels. */

import {
  clampImageWidth,
  IMAGE_SIZE_PRESETS,
  MAX_IMAGE_WIDTH,
  presetImageWidth,
} from './image-attrs';

/** How close, in pixels, a drag has to come to a preset before it is pulled onto it. */
export const SNAP_PULL = 8;

/** Share of the column one arrow key press moves a pill. */
export const KEY_STEP = 0.05;

export type ResizeSide = 'left' | 'right';

export interface ResizeInput {
  startWidth: number;
  /** Horizontal travel since the press, in pixels. */
  dx: number;
  side: ResizeSide;
  /** A centred picture grows from its middle, so each pixel of travel is two of width. */
  centred: boolean;
  /** The column's content width, zero when it cannot be measured. */
  column: number;
  /** Shift: no snapping. */
  free: boolean;
}

export interface ResizeResult {
  width: number;
  snapped: boolean;
}

/** The widest a picture may be in this column. */
export function maxWidthIn(column: number): number {
  return Math.min(MAX_IMAGE_WIDTH, column > 0 ? column : MAX_IMAGE_WIDTH);
}

export function resizeImageWidth(input: ResizeInput): ResizeResult {
  const ceiling = maxWidthIn(input.column);
  const travel = input.side === 'right' ? input.dx : -input.dx;
  const raw = input.startWidth + (input.centred ? travel * 2 : travel);
  const width = Math.min(ceiling, clampImageWidth(raw));
  if (input.free || input.column <= 0) return { width, snapped: false };
  for (const preset of IMAGE_SIZE_PRESETS) {
    const target = Math.min(ceiling, presetImageWidth(input.column, preset.fraction));
    if (Math.abs(width - target) < SNAP_PULL) return { width: target, snapped: true };
  }
  return { width, snapped: false };
}

/** The width after one arrow key on a pill, or null for a key that is not a step. */
export function steppedImageWidth(
  key: string,
  side: ResizeSide,
  width: number,
  column: number,
): number | null {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  // The key that points outward from the pill's own edge grows the picture.
  const outward = (key === 'ArrowLeft') === (side === 'left');
  const step = (column > 0 ? column : width) * KEY_STEP;
  return Math.min(maxWidthIn(column), clampImageWidth(width + (outward ? step : -step)));
}
