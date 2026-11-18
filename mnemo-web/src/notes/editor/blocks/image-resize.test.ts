import { describe, expect, it } from 'vitest';

import { resizeImageWidth, steppedImageWidth } from './image-resize';

const base = { startWidth: 300, dx: 0, side: 'right' as const, centred: false, column: 800, free: false };

describe('resizeImageWidth', () => {
  it('grows with the pointer from the right pill and against it from the left', () => {
    expect(resizeImageWidth({ ...base, dx: 50 }).width).toBe(350);
    expect(resizeImageWidth({ ...base, dx: 50, side: 'left' }).width).toBe(250);
  });

  it('follows the pointer on the free side of a right-aligned picture', () => {
    // The free edge of a right-aligned picture is its left one, so the left grip pulling left grows it.
    expect(resizeImageWidth({ ...base, dx: -50, side: 'left', free: true }).width).toBe(350);
  });

  it('moves a centred picture two pixels of width per pixel of travel', () => {
    expect(resizeImageWidth({ ...base, dx: 40, centred: true }).width).toBe(380);
  });

  it('pulls onto a preset within 8px and says so', () => {
    expect(resizeImageWidth({ ...base, dx: 105 })).toEqual({ width: 400, snapped: true });
    expect(resizeImageWidth({ ...base, dx: 120 })).toEqual({ width: 420, snapped: false });
  });

  it('snaps to the full column and never past it', () => {
    expect(resizeImageWidth({ ...base, dx: 495 })).toEqual({ width: 800, snapped: true });
    expect(resizeImageWidth({ ...base, dx: 900 }).width).toBe(800);
  });

  it('does not snap while Shift is held', () => {
    expect(resizeImageWidth({ ...base, dx: 105, free: true })).toEqual({ width: 405, snapped: false });
  });

  it('holds the 80px floor', () => {
    expect(resizeImageWidth({ ...base, dx: -900, free: true }).width).toBe(80);
  });
});

describe('steppedImageWidth', () => {
  it('moves five percent of the column, outward on the pill own side', () => {
    expect(steppedImageWidth('ArrowRight', 'right', 400, 800)).toBe(440);
    expect(steppedImageWidth('ArrowLeft', 'right', 400, 800)).toBe(360);
    expect(steppedImageWidth('ArrowLeft', 'left', 400, 800)).toBe(440);
  });

  it('ignores other keys and stops at the column', () => {
    expect(steppedImageWidth('ArrowUp', 'right', 400, 800)).toBeNull();
    expect(steppedImageWidth('ArrowRight', 'right', 790, 800)).toBe(800);
  });
});
