import {
  clampImageWidth,
  IMAGE_SIZE_PRESETS,
  MAX_IMAGE_WIDTH,
  presetImageWidth,
} from './image-attrs';

const SNAP_PULL = 8;

const KEY_STEP = 0.05;

export type ResizeSide = 'left' | 'right';

export interface ResizeInput {
  startWidth: number;
  dx: number;
  side: ResizeSide;
  // A centred picture grows from its middle so each pixel of travel adds two.
  centred: boolean;
  column: number;
  free: boolean;
}

export interface ResizeResult {
  width: number;
  snapped: boolean;
}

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

export function steppedImageWidth(
  key: string,
  side: ResizeSide,
  width: number,
  column: number,
): number | null {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
  // Outward keys grow the picture whichever side the pill is on.
  const outward = (key === 'ArrowLeft') === (side === 'left');
  const step = (column > 0 ? column : width) * KEY_STEP;
  return Math.min(maxWidthIn(column), clampImageWidth(width + (outward ? step : -step)));
}
