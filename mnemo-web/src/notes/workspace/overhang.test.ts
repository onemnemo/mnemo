import { describe, expect, it } from 'vitest';

import { overhangOf } from './overhang';

describe('overhangOf', () => {
  it('is the margin beside centred text, less the space kept at the edge', () => {
    expect(overhangOf(1400, 720, false)).toBe(308);
    expect(overhangOf(1000, 720, false)).toBe(108);
  });

  it('is all the space right of the text when a database fills the page', () => {
    expect(overhangOf(1400, 720, true)).toBe(1400 - 76 - 720 - 32);
  });

  it('is only the padding when the text is as wide as the pane', () => {
    expect(overhangOf(600, 720, false)).toBe(24);
    expect(overhangOf(600, 720, true)).toBe(44);
  });
});
