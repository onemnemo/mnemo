// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  DROP_LINE_HEIGHT,
  resolveBlockReorder,
  type BlockRow,
  type ResolveReorderInput,
} from './resolve-block-reorder';

const ROWS: BlockRow[] = [
  { index: 0, top: 0, bottom: 100 },
  { index: 1, top: 100, bottom: 200 },
  { index: 2, top: 200, bottom: 300 },
  { index: 3, top: 300, bottom: 400 },
  { index: 4, top: 400, bottom: 500 },
];

function input(overrides: Partial<ResolveReorderInput>): ResolveReorderInput {
  return {
    rows: ROWS,
    blockCount: 5,
    sourceIndex: 4,
    pointerY: 0,
    left: 40,
    width: 600,
    previousInsertIndex: null,
    ...overrides,
  };
}

describe('resolveBlockReorder nested source (extraction)', () => {
  it('suppresses no gap, so every top-level boundary is a real landing', () => {
    const target = resolveBlockReorder(input({ sourceIndex: null, pointerY: 10 }));
    expect(target?.insertIndex).toBe(0);
    expect(target?.moveTo).toBe(0);
  });

  it('is not shifted, so moveTo equals the gap', () => {
    const target = resolveBlockReorder(input({ sourceIndex: null, pointerY: 490 }));
    expect(target?.insertIndex).toBe(5);
    expect(target?.moveTo).toBe(5);
  });

  it('resolves against a single-block document, where a top-level move cannot', () => {
    const rows = [ROWS[0]];
    expect(resolveBlockReorder(input({ rows, blockCount: 1, sourceIndex: 0, pointerY: 90 }))).toBeNull();
    const target = resolveBlockReorder(input({ rows, blockCount: 1, sourceIndex: null, pointerY: 90 }));
    expect(target?.insertIndex).toBe(1);
    expect(target?.moveTo).toBe(1);
  });
});

describe('resolveBlockReorder bands', () => {
  it('top quarter of a row inserts before it', () => {
    expect(resolveBlockReorder(input({ pointerY: 110 }))?.insertIndex).toBe(1);
  });

  it('bottom quarter of a row inserts after it', () => {
    expect(resolveBlockReorder(input({ pointerY: 290 }))?.insertIndex).toBe(3);
  });

  it('a first entry into the middle band splits on the midpoint', () => {
    expect(resolveBlockReorder(input({ pointerY: 149 }))?.insertIndex).toBe(1);
    expect(resolveBlockReorder(input({ pointerY: 150 }))?.insertIndex).toBe(2);
  });

  it('the middle band is sticky, keeping whichever edge is shown', () => {
    expect(resolveBlockReorder(input({ pointerY: 140, previousInsertIndex: 1 }))?.insertIndex).toBe(1);
    expect(resolveBlockReorder(input({ pointerY: 130, previousInsertIndex: 2 }))?.insertIndex).toBe(2);
  });

  it('a prior edge belonging to another row does not stick', () => {
    expect(resolveBlockReorder(input({ pointerY: 149, previousInsertIndex: 99 }))?.insertIndex).toBe(1);
  });

  it('floors the snap band at 4px for short rows', () => {
    const rows: BlockRow[] = [
      { index: 0, top: 0, bottom: 10 },
      { index: 1, top: 10, bottom: 20 },
    ];
    expect(resolveBlockReorder(input({ rows, blockCount: 2, sourceIndex: 1, pointerY: 3 }))?.insertIndex).toBe(0);
    expect(resolveBlockReorder(input({ rows, blockCount: 2, sourceIndex: 0, pointerY: 18 }))?.insertIndex).toBe(2);
  });
});

describe('resolveBlockReorder edges', () => {
  it('above the first row inserts before it', () => {
    expect(resolveBlockReorder(input({ pointerY: -20 }))?.insertIndex).toBe(0);
  });

  it('below the last realized row appends at the document end', () => {
    expect(resolveBlockReorder(input({ sourceIndex: 0, pointerY: 600 }))?.insertIndex).toBe(5);
  });

  it('a pointer in the margin gap targets the shared boundary, not the document end', () => {
    const rows: BlockRow[] = [
      { index: 0, top: 0, bottom: 100 },
      { index: 1, top: 108, bottom: 208 },
    ];
    const target = resolveBlockReorder(input({ rows, blockCount: 3, sourceIndex: 2, pointerY: 104 }));
    expect(target?.insertIndex).toBe(1);
  });

  it('past the last realized row inserts at the true end, not after the last visible block', () => {
    const rows: BlockRow[] = [
      { index: 0, top: 0, bottom: 100 },
      { index: 1, top: 100, bottom: 200 },
    ];
    const target = resolveBlockReorder(input({ rows, blockCount: 5, sourceIndex: 0, pointerY: 400 }));
    expect(target?.insertIndex).toBe(5);
    expect(target?.moveTo).toBe(4);
    expect(target?.line.top).toBe(200 - DROP_LINE_HEIGHT / 2);
  });
});

describe('resolveBlockReorder no-op suppression', () => {
  it('is null when the block would land on its own slot', () => {
    expect(resolveBlockReorder(input({ sourceIndex: 0, pointerY: 10 }))).toBeNull();
  });

  it('is null when the block would land in the gap right after itself', () => {
    expect(resolveBlockReorder(input({ sourceIndex: 0, pointerY: 90 }))).toBeNull();
  });

  it('is null for a single-block document', () => {
    expect(resolveBlockReorder(input({ rows: [ROWS[0]], blockCount: 1, sourceIndex: 0, pointerY: 50 }))).toBeNull();
  });
});

describe('resolveBlockReorder move index and line', () => {
  it('shifts the move target down by one when moving forward past its own slot', () => {
    const target = resolveBlockReorder(input({ sourceIndex: 0, pointerY: 210 }));
    expect(target?.insertIndex).toBe(2);
    expect(target?.moveTo).toBe(1);
  });

  it('does not shift the move target when moving backward', () => {
    const target = resolveBlockReorder(input({ sourceIndex: 4, pointerY: 10 }));
    expect(target?.insertIndex).toBe(0);
    expect(target?.moveTo).toBe(0);
  });

  it('draws the line at the boundary block top, centred on the gap', () => {
    const target = resolveBlockReorder(input({ sourceIndex: 0, pointerY: 210 }));
    expect(target?.line).toEqual({
      top: 200 - DROP_LINE_HEIGHT / 2,
      left: 40,
      width: 600,
      height: DROP_LINE_HEIGHT,
    });
  });

  it('draws the append line at the last realized row bottom', () => {
    const target = resolveBlockReorder(input({ sourceIndex: 0, pointerY: 490 }));
    expect(target?.insertIndex).toBe(5);
    expect(target?.line.top).toBe(500 - DROP_LINE_HEIGHT / 2);
  });
});

describe('resolveBlockReorder with a dragged run', () => {
  it('suppresses every gap inside and beside the run', () => {
    expect(resolveBlockReorder(input({ sourceIndex: 1, sourceEndIndex: 2, pointerY: 110 }))).toBeNull();
    expect(resolveBlockReorder(input({ sourceIndex: 1, sourceEndIndex: 2, pointerY: 290 }))).toBeNull();
  });

  it('lands past the run shifted down by its whole length', () => {
    const target = resolveBlockReorder(input({ sourceIndex: 0, sourceEndIndex: 1, pointerY: 490 }));
    expect(target?.insertIndex).toBe(5);
    expect(target?.moveTo).toBe(3);
  });

  it('lands before the run unshifted', () => {
    const target = resolveBlockReorder(input({ sourceIndex: 3, sourceEndIndex: 4, pointerY: 110 }));
    expect(target?.insertIndex).toBe(1);
    expect(target?.moveTo).toBe(1);
  });
});
