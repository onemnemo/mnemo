import type { Node as PMNode } from 'prosemirror-model';

export function imagePathOf(node: PMNode): string {
  return String(node.attrs.path ?? '');
}

export function imageAlignOf(node: PMNode): string {
  const align = String(node.attrs.align ?? 'left');
  return align === 'center' || align === 'right' ? align : 'left';
}

export function imageWidthOf(node: PMNode): number {
  return Number(node.attrs.width) || 0;
}

// Keeps a usable hit target for the resize grips.
export const MIN_IMAGE_WIDTH = 80;
export const MAX_IMAGE_WIDTH = 1600;

const PRESET_TOLERANCE = 0.02;

export interface ImageSizePreset {
  readonly id: string;
  readonly fraction: number;
}

export const IMAGE_SIZE_PRESETS: readonly ImageSizePreset[] = [
  { id: 'quarter', fraction: 0.25 },
  { id: 'half', fraction: 0.5 },
  { id: 'three-quarters', fraction: 0.75 },
  { id: 'full', fraction: 1 },
];

export function clampImageWidth(width: number): number {
  return Math.round(Math.min(MAX_IMAGE_WIDTH, Math.max(MIN_IMAGE_WIDTH, width)));
}

export function presetImageWidth(columnWidth: number, fraction: number): number {
  return clampImageWidth(columnWidth * fraction);
}

// Compares committed pixels because a clamped preset never matches its raw fraction.
export function isPresetImageWidth(width: number, columnWidth: number, fraction: number): boolean {
  if (width <= 0 || columnWidth <= 0) return false;
  const committed = presetImageWidth(columnWidth, fraction);
  return Math.abs(width - committed) <= committed * PRESET_TOLERANCE;
}
