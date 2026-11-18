import { describe, expect, it } from 'vitest';
import { boxLine, CHROME_HEIGHT, chromeRowGeometry, chromeRowTop, rowTopForLine, splitterBarY, SPLITTER_BAR_REACH } from './chrome-row';

describe('rowTopForLine', () => {
  // The row is 28px tall and its buttons are centred in it, so the row's centre is the line's.
  it.each([
    ['a paragraph line', { top: 100, height: 26.4 }, 99.2],
    ['a heading one line', { top: 100, height: 34 }, 103],
    ['a heading four line', { top: 100, height: 20 }, 96],
    ['a code header strip', { top: 100, height: 36 }, 104],
    ['a table header cell line', { top: 100, height: 23 }, 97.5],
    ['a divider', { top: 100, height: 1 }, 86.5],
    ['a one line equation', { top: 100, height: 24 }, 98],
  ])('centres the row on %s', (_name, line, top) => {
    const row = rowTopForLine(line, CHROME_HEIGHT);
    expect(row).toBeCloseTo(top, 5);
    expect(row + CHROME_HEIGHT / 2).toBeCloseTo(line.top + line.height / 2, 5);
  });
});

describe('boxLine', () => {
  it('keeps the top of a tall block, as high as one row at most', () => {
    expect(boxLine({ top: 40, height: 360 })).toEqual({ top: 40, height: CHROME_HEIGHT });
  });

  it('takes the whole of a block shorter than a row', () => {
    expect(boxLine({ top: 40, height: 1 })).toEqual({ top: 40, height: 1 });
    expect(boxLine({ top: 40, height: -5 })).toEqual({ top: 40, height: 0 });
  });
});

describe('chromeRowTop with a line', () => {
  const note = { rowHeight: 28, clipTop: 48, clipBottom: 800, blockTop: 300, blockBottom: 400 };

  it('sits where the line puts it instead of on the block top', () => {
    expect(chromeRowTop({ ...note, rowTop: 306 })).toBe(306);
  });

  it('still holds the row inside the note and drops it with the block', () => {
    expect(chromeRowTop({ ...note, blockTop: -400, blockBottom: 600, rowTop: -390 })).toBe(48);
    expect(chromeRowTop({ ...note, blockTop: -90, blockBottom: -50, rowTop: -80 })).toBeNull();
  });
});

describe('splitterBarY', () => {
  // A 200px column group whose splitter starts at y 0. The bar is 56px at most, so 28px either side of its centre.
  const splitter = { splitterTop: 0, splitterHeight: 200 };

  it('leaves the bar at the middle when the row is far from it', () => {
    expect(splitterBarY({ ...splitter, rowTop: 0, rowBottom: 28 })).toBeNull();
    expect(splitterBarY({ ...splitter, rowTop: 172, rowBottom: 200 })).toBeNull();
  });

  it('moves the bar above a row that covers the middle', () => {
    expect(splitterBarY({ ...splitter, rowTop: 90, rowBottom: 118 })).toEqual({ y: 90 - 4 - SPLITTER_BAR_REACH / 2, height: null });
  });

  it('moves the bar below the row when there is more room there', () => {
    expect(splitterBarY({ ...splitter, rowTop: 50, rowBottom: 78 })).toEqual({ y: 78 + 4 + SPLITTER_BAR_REACH / 2, height: null });
  });

  it('keeps the bar clear of the row by 4px and inside the group for any row position', () => {
    for (let top = 0; top <= 172; top += 4) {
      const bar = splitterBarY({ ...splitter, rowTop: top, rowBottom: top + 28 });
      if (bar === null) continue;
      const half = (bar.height ?? SPLITTER_BAR_REACH) / 2;
      expect(bar.y - half <= top - 4 || bar.y + half >= top + 28 + 4).toBe(true);
      expect(bar.y - half).toBeGreaterThanOrEqual(0);
      expect(bar.y + half).toBeLessThanOrEqual(200);
    }
  });

  it('measures from the splitter top, not the viewport', () => {
    expect(splitterBarY({ splitterTop: 300, splitterHeight: 200, rowTop: 390, rowBottom: 418 })).toEqual(
      splitterBarY({ ...splitter, rowTop: 90, rowBottom: 118 }),
    );
  });

  it('shrinks the bar to the free part of the gap when the group is short', () => {
    // 60px group, row over 14 to 42: 10px above and 14px below once 4px of air is kept, so below wins.
    expect(splitterBarY({ splitterTop: 0, splitterHeight: 60, rowTop: 14, rowBottom: 42 })).toEqual({ y: 53, height: 14 });
  });

  it('never goes shorter than 12px, and then leaves the bar where it is', () => {
    expect(splitterBarY({ splitterTop: 0, splitterHeight: 50, rowTop: 10, rowBottom: 38 })).toBeNull();
  });
});

describe('chromeRowGeometry reserve', () => {
  it('moves the row left by the room asked for', () => {
    const plain = chromeRowGeometry({ blockLeft: 235, rootLeft: 235 });
    const table = chromeRowGeometry({ blockLeft: 235, rootLeft: 235, reserve: 12 });
    expect(plain.left - table.left).toBe(12);
  });

  it('keeps a row with no reserve where the block puts it, wherever that is', () => {
    expect(chromeRowGeometry({ blockLeft: 40, rootLeft: 100 }).left).toBe(-16);
  });
});
