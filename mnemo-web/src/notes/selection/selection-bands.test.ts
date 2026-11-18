// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { selectionBands, type Rect } from './selection-bands';

/** A block of `height` starting at `top`, spanning the measure. */
function block(top: number, height: number): Rect {
  return { top, bottom: top + height, left: 100, right: 500 };
}

const joined = () => true;
const separate = () => false;

describe('selectionBands', () => {
  it('pads a lone block on both ends and bleeds past the measure', () => {
    const [band] = selectionBands([block(100, 30)], joined);
    expect(band.top).toBe(98);
    expect(band.height).toBe(34);
    expect(band.left).toBe(94);
    expect(band.width).toBe(412);
  });

  it('joins two neighbours into one wash across the space between them', () => {
    // 30px of leading between them: one band, with the outer ends padded.
    const bands = selectionBands([block(100, 20), block(150, 20)], joined);
    expect(bands).toHaveLength(1);
    expect(bands[0].top).toBe(98);
    expect(bands[0].height).toBe(74);
  });

  it('draws the same wash whatever the leading is', () => {
    const tight = selectionBands([block(0, 20), block(26, 20)], joined);
    const loose = selectionBands([block(0, 20), block(120, 20)], joined);
    expect(tight).toHaveLength(1);
    expect(loose).toHaveLength(1);
    expect(tight[0].height).toBe(50);
    expect(loose[0].height).toBe(144);
  });

  it('rounds only the two ends of a run', () => {
    const [run] = selectionBands([block(0, 20), block(30, 20), block(60, 20)], joined);
    expect(run.roundTop).toBe(true);
    expect(run.roundBottom).toBe(true);
  });

  it('squares the joint between two stacked bands of different widths', () => {
    const narrow: Rect = { top: 40, bottom: 60, left: 120, right: 480 };
    const [a, b] = selectionBands([block(0, 20), narrow], joined);
    expect(a.roundTop).toBe(true);
    expect(a.roundBottom).toBe(false);
    expect(b.roundTop).toBe(false);
    expect(b.roundBottom).toBe(true);
    expect(a.top + a.height).toBe(b.top);
  });

  it('keeps both padded edges where the selection skips a block', () => {
    // Two runs, not one: the unselected block between them must show through.
    const [first, second] = selectionBands([block(0, 20), block(200, 20)], separate);
    expect(first.top + first.height).toBe(22);
    expect(second.top).toBe(198);
    expect(first.roundBottom && second.roundTop).toBe(true);
  });

  it('pads both of two blocks that sit side by side', () => {
    // A two-column row: there is no vertical space between the cells to divide.
    const left: Rect = { top: 100, bottom: 140, left: 100, right: 290 };
    const right: Rect = { top: 100, bottom: 160, left: 310, right: 500 };
    const [a, b] = selectionBands([left, right], joined);
    expect(a.top).toBe(98);
    expect(a.height).toBe(44);
    expect(b.top).toBe(98);
    expect(b.height).toBe(64);
  });

  it('never returns a negative height', () => {
    // Overlapping rects (a nested row's own box against its child) must not
    // invert into a band drawn upwards.
    const bands = selectionBands([block(0, 100), block(10, 10)], joined);
    for (const band of bands) expect(band.height).toBeGreaterThanOrEqual(0);
  });
});
