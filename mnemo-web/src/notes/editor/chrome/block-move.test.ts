// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { EditorState } from 'prosemirror-state';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, span } from '../mapper/fixtures';
import { undo } from '../history';
import {
  extractBlockTransaction,
  moveBlockIntoCellTransaction,
  moveBlockRunTransaction,
  moveBlockTransaction,
  nestListItemTransaction,
} from './block-move';

type Blocks = Parameters<typeof buildNoteEditState>[0];

function mount(blocks: Blocks): EditorState {
  const built = buildNoteEditState(blocks);
  if (!built.ok) throw new Error('fixture did not build');
  return built.state;
}

/** The first text span of each top-level block, in document order. */
function order(state: EditorState): string[] {
  const out: string[] = [];
  state.doc.forEach((node) => out.push(node.textContent));
  return out;
}

function sids(state: EditorState): string[] {
  const out: string[] = [];
  state.doc.forEach((node) => out.push(String(node.attrs.sid)));
  return out;
}

function threeBlocks(): EditorState {
  return mount([
    block('Text', [span('one')]),
    block('Text', [span('two')]),
    block('Text', [span('three')]),
  ]);
}

describe('moveBlockTransaction', () => {
  it('moves a block forward to the end', () => {
    const state = threeBlocks();
    const tr = moveBlockTransaction(state, 0, 2);
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);
    expect(order(next)).toEqual(['two', 'three', 'one']);
  });

  it('moves a block backward to the front', () => {
    const state = threeBlocks();
    const next = state.apply(moveBlockTransaction(state, 2, 0)!);
    expect(order(next)).toEqual(['three', 'one', 'two']);
  });

  it('carries the moved block sid across the move', () => {
    const state = threeBlocks();
    const before = sids(state);
    const next = state.apply(moveBlockTransaction(state, 0, 2)!);
    // The block that was first is now last, still under its original sid.
    expect(sids(next)).toEqual([before[1], before[2], before[0]]);
  });

  it('is one undo step: a single undo restores the whole order', () => {
    const state = threeBlocks();
    const moved = state.apply(moveBlockTransaction(state, 0, 2)!);
    expect(order(moved)).toEqual(['two', 'three', 'one']);

    let restored = moved;
    undo(moved, (tr) => {
      restored = moved.apply(tr);
    });
    expect(order(restored)).toEqual(['one', 'two', 'three']);
  });

  it('rejects an out-of-range or no-op move', () => {
    const state = threeBlocks();
    expect(moveBlockTransaction(state, 1, 1)).toBeNull();
    expect(moveBlockTransaction(state, -1, 0)).toBeNull();
    expect(moveBlockTransaction(state, 3, 0)).toBeNull();
    expect(moveBlockTransaction(state, 0, 3)).toBeNull();
  });
});

/** [one] [twoColumn: left(a, b) | right(c)] - a nested run beside a lone cell child. */
function columnDoc(): EditorState {
  return mount([
    block('Text', [span('one')]),
    block('TwoColumn', [span('')], { kind: 'twoColumn', splitRatio: 0.5 }, {
      children: [
        block('ColumnGroup', [span('')], { kind: 'empty' }, {
          children: [block('Text', [span('a')]), block('Text', [span('b')])],
        }),
        block('ColumnGroup', [span('')], { kind: 'empty' }, {
          children: [block('Text', [span('c')])],
        }),
      ],
    }),
  ]);
}

/** Position and sid of the first paragraph whose text is `text`, at any depth. */
function findParagraph(state: EditorState, text: string): { pos: number; sid: string } {
  let found: { pos: number; sid: string } | null = null;
  state.doc.descendants((node, pos) => {
    if (found) return false;
    if (node.type.name === 'paragraph' && node.textContent === text) {
      found = { pos, sid: String(node.attrs.sid) };
      return false;
    }
    return true;
  });
  if (!found) throw new Error(`no paragraph "${text}"`);
  return found;
}

describe('extractBlockTransaction', () => {
  it('moves a cell child to a top-level gap, sid intact', () => {
    const state = columnDoc();
    const target = findParagraph(state, 'a');
    const next = state.apply(extractBlockTransaction(state, target.pos, target.sid, 0)!);
    expect(order(next)).toEqual(['a', 'one', 'bc']);
    expect(String(next.doc.child(0).attrs.sid)).toBe(target.sid);
    // The cell keeps its remaining child.
    expect(findParagraph(next, 'b').pos).toBeGreaterThan(0);
  });

  it('reseeds an emptied cell through the column-repair invariant, in the same step', () => {
    const state = columnDoc();
    const target = findParagraph(state, 'c');
    const next = state.apply(extractBlockTransaction(state, target.pos, target.sid, 2)!);
    expect(order(next)).toEqual(['one', 'ab', 'c']);
    // The right cell was emptied and repaired with a placeholder paragraph.
    const rightCell = next.doc.child(1).child(2);
    expect(rightCell.type.name).toBe('columnGroup');
    const children: string[] = [];
    rightCell.forEach((child) => {
      if (child.type.name === 'paragraph') children.push(child.textContent);
    });
    expect(children).toEqual(['']);
  });

  it('is one undo step, repair included', () => {
    const state = columnDoc();
    const target = findParagraph(state, 'c');
    const moved = state.apply(extractBlockTransaction(state, target.pos, target.sid, 2)!);
    let restored = moved;
    undo(moved, (tr) => {
      restored = moved.apply(tr);
    });
    expect(order(restored)).toEqual(['one', 'abc']);
    expect(findParagraph(restored, 'c').sid).toBe(target.sid);
  });

  it('refuses a stale position, a top-level source, and an out-of-range gap', () => {
    const state = columnDoc();
    const target = findParagraph(state, 'a');
    expect(extractBlockTransaction(state, target.pos, 'not-the-sid', 0)).toBeNull();
    expect(extractBlockTransaction(state, 0, String(state.doc.child(0).attrs.sid), 1)).toBeNull();
    expect(extractBlockTransaction(state, target.pos, target.sid, 5)).toBeNull();
  });
});

/** Position and sid of the left (0) or right (1) cell of the first two-column, at any depth. */
function findCell(state: EditorState, side: 0 | 1): { pos: number; sid: string } {
  let found: { pos: number; sid: string } | null = null;
  state.doc.descendants((node, pos) => {
    if (found || node.type.name !== 'twoColumn') return !found;
    const cell = node.child(side + 1);
    let cellPos = pos + 1 + node.child(0).nodeSize;
    if (side === 1) cellPos += node.child(1).nodeSize;
    found = { pos: cellPos, sid: String(cell.attrs.sid) };
    return false;
  });
  if (!found) throw new Error('no two-column');
  return found;
}

/** The texts of each cell's block children in the first two-column, left then right. */
function cellTexts(state: EditorState): string[][] {
  let found: string[][] | null = null;
  state.doc.descendants((node) => {
    if (found || node.type.name !== 'twoColumn') return !found;
    found = [node.child(1), node.child(2)].map((cell) => {
      const texts: string[] = [];
      cell.forEach((child, _offset, index) => {
        if (index > 0) texts.push(child.textContent);
      });
      return texts;
    });
    return false;
  });
  if (!found) throw new Error('no two-column');
  return found;
}

describe('moveBlockIntoCellTransaction', () => {
  it('moves a top-level block into a cell at the chosen slot, sid intact', () => {
    const state = columnDoc();
    const one = findParagraph(state, 'one');
    const right = findCell(state, 1);
    const tr = moveBlockIntoCellTransaction(state, one.pos, one.sid, right.pos, right.sid, 0);
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);
    expect(order(next).length).toBe(1);
    expect(cellTexts(next)).toEqual([['a', 'b'], ['one', 'c']]);
    expect(findParagraph(next, 'one').sid).toBe(one.sid);
  });

  it('moves a block from one cell to the other', () => {
    const state = columnDoc();
    const a = findParagraph(state, 'a');
    const right = findCell(state, 1);
    const next = state.apply(moveBlockIntoCellTransaction(state, a.pos, a.sid, right.pos, right.sid, 1)!);
    expect(cellTexts(next)).toEqual([['b'], ['c', 'a']]);
  });

  it('reorders within a cell, with the slot counted after the block leaves', () => {
    const state = columnDoc();
    const a = findParagraph(state, 'a');
    const left = findCell(state, 0);
    const next = state.apply(moveBlockIntoCellTransaction(state, a.pos, a.sid, left.pos, left.sid, 1)!);
    expect(cellTexts(next)).toEqual([['b', 'a'], ['c']]);
  });

  it('reseeds a cell it empties through the column-repair invariant, in the same step', () => {
    const state = columnDoc();
    const c = findParagraph(state, 'c');
    const left = findCell(state, 0);
    const moved = state.apply(moveBlockIntoCellTransaction(state, c.pos, c.sid, left.pos, left.sid, 2)!);
    expect(cellTexts(moved)).toEqual([['a', 'b', 'c'], ['']]);

    let restored = moved;
    undo(moved, (tr) => {
      restored = moved.apply(tr);
    });
    expect(cellTexts(restored)).toEqual([['a', 'b'], ['c']]);
  });

  it('is one undo step for a block leaving the page', () => {
    const state = columnDoc();
    const one = findParagraph(state, 'one');
    const left = findCell(state, 0);
    const moved = state.apply(moveBlockIntoCellTransaction(state, one.pos, one.sid, left.pos, left.sid, 2)!);
    expect(order(moved).length).toBe(1);

    let restored = moved;
    undo(moved, (tr) => {
      restored = moved.apply(tr);
    });
    expect(order(restored)).toEqual(['one', 'abc']);
    expect(cellTexts(restored)).toEqual([['a', 'b'], ['c']]);
  });

  it('refuses a stale block, a stale cell, an out-of-range slot and the block\'s own slot', () => {
    const state = columnDoc();
    const a = findParagraph(state, 'a');
    const b = findParagraph(state, 'b');
    const left = findCell(state, 0);
    const right = findCell(state, 1);
    expect(moveBlockIntoCellTransaction(state, a.pos, b.sid, right.pos, right.sid, 0)).toBeNull();
    expect(moveBlockIntoCellTransaction(state, a.pos, a.sid, right.pos, left.sid, 0)).toBeNull();
    expect(moveBlockIntoCellTransaction(state, a.pos, a.sid, right.pos, right.sid, 2)).toBeNull();
    expect(moveBlockIntoCellTransaction(state, a.pos, a.sid, right.pos, right.sid, -1)).toBeNull();
    expect(moveBlockIntoCellTransaction(state, a.pos, a.sid, left.pos, left.sid, 0)).toBeNull();
  });

  it('refuses to move a layout into one of its own cells', () => {
    const state = columnDoc();
    const layoutPos = state.doc.child(0).nodeSize;
    const layout = state.doc.child(1);
    const left = findCell(state, 0);
    expect(
      moveBlockIntoCellTransaction(state, layoutPos, String(layout.attrs.sid), left.pos, left.sid, 0),
    ).toBeNull();
  });
});

describe('moveBlockRunTransaction', () => {
  function five(): EditorState {
    return mount(['a', 'b', 'c', 'd', 'e'].map((text) => block('Text', [span(text)])));
  }

  it('moves a run forward and back as one step each', () => {
    const state = five();
    const tr = moveBlockRunTransaction(state, 1, 2, 2);
    if (!tr) throw new Error('no move');
    expect(order(state.apply(tr))).toEqual(['a', 'd', 'b', 'c', 'e']);
    const back = moveBlockRunTransaction(state.apply(tr), 2, 3, 1);
    expect(order(state.apply(tr).apply(back as never))).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('keeps the sids of the moved blocks', () => {
    const state = five();
    const before = sids(state);
    const next = state.apply(moveBlockRunTransaction(state, 0, 1, 3) as never);
    expect(sids(next)).toEqual([before[2], before[3], before[4], before[0], before[1]]);
  });

  it('refuses a no-op and an out of range run', () => {
    const state = five();
    expect(moveBlockRunTransaction(state, 1, 2, 1)).toBeNull();
    expect(moveBlockRunTransaction(state, 3, 5, 0)).toBeNull();
    expect(moveBlockRunTransaction(state, 3, 4, 4)).toBeNull();
  });
});

describe('nestListItemTransaction', () => {
  function list(): EditorState {
    return mount([
      block('BulletList', [span('one')]),
      block('BulletList', [span('two')], { kind: 'empty' }, {
        children: [block('BulletList', [span('two child')])],
      }),
      block('Text', [span('plain')]),
      block('BulletList', [span('four')]),
    ]);
  }

  function posOf(state: EditorState, text: string): { pos: number; sid: string } {
    let found = { pos: -1, sid: '' };
    state.doc.descendants((node, pos) => {
      if (found.pos < 0 && node.firstChild?.textContent === text && node.attrs.sid) {
        found = { pos, sid: String(node.attrs.sid) };
      }
    });
    return found;
  }

  it('nests an item under the item above it as its last child', () => {
    const state = list();
    const [one, two] = [posOf(state, 'one'), posOf(state, 'two')];
    const next = state.apply(nestListItemTransaction(state, two.pos, two.sid, one.pos, one.sid) as never);
    expect(next.doc.childCount).toBe(3);
    expect(next.doc.child(0).childCount).toBe(2);
    expect(next.doc.child(0).lastChild?.textContent).toBe('twotwo child');
  });

  it('carries the item children along and keeps every sid', () => {
    const state = list();
    const four = posOf(state, 'four');
    const two = posOf(state, 'two');
    const next = state.apply(nestListItemTransaction(state, four.pos, four.sid, two.pos, two.sid) as never);
    const parent = next.doc.child(1);
    expect(parent.childCount).toBe(3);
    expect(parent.lastChild?.attrs.sid).toBe(four.sid);
    const moved = state.apply(nestListItemTransaction(state, two.pos, two.sid, four.pos, four.sid) as never);
    expect(moved.doc.lastChild?.lastChild?.attrs.sid).toBe(two.sid);
    expect(moved.doc.lastChild?.lastChild?.textContent).toBe('twotwo child');
  });

  it('nests an item that is itself nested', () => {
    const state = list();
    const child = posOf(state, 'two child');
    const one = posOf(state, 'one');
    const next = state.apply(nestListItemTransaction(state, child.pos, child.sid, one.pos, one.sid) as never);
    expect(next.doc.child(0).lastChild?.attrs.sid).toBe(child.sid);
    expect(next.doc.child(1).childCount).toBe(1);
  });

  it('is one undo step', () => {
    const state = list();
    const [one, two] = [posOf(state, 'one'), posOf(state, 'two')];
    const tr = nestListItemTransaction(state, two.pos, two.sid, one.pos, one.sid);
    if (!tr) throw new Error('no nest');
    const next = state.apply(tr);
    expect(order(next)).toHaveLength(3);
    let restored = next;
    undo(next, (undoTr) => {
      restored = next.apply(undoTr);
    });
    expect(order(restored)).toEqual(order(state));
    expect(restored.doc.eq(state.doc)).toBe(true);
  });

  it('refuses a record that is stale, a plain block, or an item under itself', () => {
    const state = list();
    const [one, two] = [posOf(state, 'one'), posOf(state, 'two')];
    const plain = posOf(state, 'plain');
    expect(nestListItemTransaction(state, two.pos, 'someone else', one.pos, one.sid)).toBeNull();
    expect(nestListItemTransaction(state, plain.pos, plain.sid, one.pos, one.sid)).toBeNull();
    expect(nestListItemTransaction(state, one.pos, one.sid, plain.pos, plain.sid)).toBeNull();
    expect(nestListItemTransaction(state, two.pos, two.sid, two.pos, two.sid)
    ).toBeNull();
    expect(nestListItemTransaction(state, two.pos, two.sid, one.pos, 'someone else')).toBeNull();
  });
});
