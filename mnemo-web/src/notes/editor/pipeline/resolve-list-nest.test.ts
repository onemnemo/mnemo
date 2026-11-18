// @vitest-environment node
import { describe, expect, it } from 'vitest';

import type { BlockRow, ResolveReorderInput } from './resolve-block-reorder';
import {
  NEST_INDENT,
  NEST_THRESHOLD,
  resolveListNest,
  type ListRow,
  type ResolveListNestInput,
} from './resolve-list-nest';

/** Five 100px blocks from y=0, the column at x=40, each item's text starting at x=64. */
const ROWS: BlockRow[] = [0, 1, 2, 3, 4].map((index) => ({ index, top: index * 100, bottom: index * 100 + 100 }));
const TEXT_LEFT = 64;
const LIST_ROWS: ListRow[] = ROWS.map((row) => ({
  index: row.index,
  pos: row.index * 10,
  sid: `s${String(row.index)}`,
  textLeft: TEXT_LEFT,
}));

function reorder(overrides: Partial<ResolveReorderInput> = {}): ResolveReorderInput {
  return {
    rows: ROWS,
    blockCount: 5,
    sourceIndex: 3,
    pointerY: 195,
    left: 40,
    width: 600,
    previousInsertIndex: null,
    ...overrides,
  };
}

function input(overrides: Partial<ResolveListNestInput> = {}, base: Partial<ResolveReorderInput> = {}): ResolveListNestInput {
  const rows = reorder(base);
  return {
    reorder: rows,
    listRows: LIST_ROWS,
    pointer: { x: TEXT_LEFT + NEST_THRESHOLD + 4, y: rows.pointerY },
    source: { isListItem: true, index: rows.sourceIndex, parentPos: null, isRun: false },
    ...overrides,
  };
}

describe('resolveListNest', () => {
  it('nests under the item above the gap once the pointer is past its text', () => {
    const target = resolveListNest(input());
    expect(target).toMatchObject({ kind: 'list-nest', pos: 10, sid: 's1', insertIndex: 2 });
  });

  it('steps the line in one indent under the item, at its bottom', () => {
    const target = resolveListNest(input());
    expect(target?.line).toEqual({ top: 199, left: 40 + NEST_INDENT, width: 600 - NEST_INDENT, height: 2 });
  });

  it('declines while the pointer is left of the threshold', () => {
    expect(resolveListNest(input({ pointer: { x: TEXT_LEFT + NEST_THRESHOLD - 1, y: 195 } }))).toBeNull();
    expect(resolveListNest(input({ pointer: { x: 10, y: 195 } }))).toBeNull();
  });

  it('turns the gap under the item above its own slot into a nest, which a reorder would drop', () => {
    const target = resolveListNest(input({}, { sourceIndex: 2, pointerY: 195 }));
    expect(target).toMatchObject({ pos: 10, insertIndex: 2 });
  });

  it('nests under an item further down the page', () => {
    const target = resolveListNest(input({}, { sourceIndex: 0, pointerY: 395 }));
    expect(target).toMatchObject({ pos: 30, sid: 's3', insertIndex: 4 });
  });

  it('does not nest an item under itself', () => {
    expect(resolveListNest(input({}, { sourceIndex: 1, pointerY: 195 }))).toBeNull();
  });

  it('declines a block that is not a list item', () => {
    const source = { isListItem: false, index: 3, parentPos: null, isRun: false };
    expect(resolveListNest(input({ source }))).toBeNull();
  });

  it('declines under a block that is not a list item', () => {
    const listRows = LIST_ROWS.filter((row) => row.index !== 1);
    expect(resolveListNest(input({ listRows }))).toBeNull();
  });

  it('declines a run', () => {
    const source = { isListItem: true, index: 3, parentPos: null, isRun: true };
    expect(resolveListNest(input({ source }))).toBeNull();
  });

  it('declines a nested item dropped under the item already holding it', () => {
    const source = { isListItem: true, index: null, parentPos: 10, isRun: false };
    expect(resolveListNest(input({ source }, { sourceIndex: null }))).toBeNull();
  });

  it('nests a nested item under another item', () => {
    const source = { isListItem: true, index: null, parentPos: 40, isRun: false };
    expect(resolveListNest(input({ source }, { sourceIndex: null }))).toMatchObject({ pos: 10 });
  });

  it('has no parent above the first gap', () => {
    expect(resolveListNest(input({}, { pointerY: 10 }))).toBeNull();
  });

  it('has nothing to nest into without measured rows', () => {
    expect(resolveListNest(input({}, { rows: [] }))).toBeNull();
  });
});
