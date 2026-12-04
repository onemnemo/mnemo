import { describe, expect, it } from 'vitest';
import { gapBetween, type Margins } from './gaps';

function margins(topPositive: number, bottomPositive: number, topNegative = 0, bottomNegative = 0): Margins {
  return { topPositive, topNegative, bottomPositive, bottomNegative };
}

describe('gapBetween', () => {
  it('takes the larger of two positive margins', () => {
    expect(gapBetween(margins(0, 8), margins(32, 4))).toBe(32);
    expect(gapBetween(margins(0, 8), margins(4, 4))).toBe(8);
  });

  it('takes the most negative of two negative margins', () => {
    expect(gapBetween(margins(0, 0, 0, -4), margins(0, 0, -10, 0))).toBe(-10);
  });

  it('adds the largest positive and the most negative margin', () => {
    expect(gapBetween(margins(12, 28, -21, -22), margins(0, 8))).toBe(28 - 22);
    expect(gapBetween(margins(0, 8), margins(12, 28, -21, -22))).toBe(12 - 21);
  });
});
