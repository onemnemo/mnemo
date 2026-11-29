// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';

import { createEditorSchema } from '../schema';
import { invariantPipeline } from '../pipeline/invariants';
import { blockChildrenOf, lineOf, lineText } from './shared';
import { displaySplitRatio } from './columns';
import { insertTwoColumn } from './slash-insert';

const { schema, registry } = createEditorSchema();

function line(text?: string): PMNode {
  return schema.nodes.line.create(null, text ? schema.text(text) : null);
}
function para(text?: string, sid = ''): PMNode {
  return schema.nodes.paragraph.create({ sid }, line(text));
}
function column(...blocks: PMNode[]): PMNode {
  return schema.nodes.columnGroup.create(null, [line(), ...blocks]);
}
function twoColumn(left: PMNode, right: PMNode): PMNode {
  return schema.nodes.twoColumn.create(null, [line(), left, right]);
}
function tableCell(text?: string): PMNode {
  return schema.nodes.tableCell.create(null, line(text));
}
function tableRow(...cells: PMNode[]): PMNode {
  return schema.nodes.tableRow.create(null, [line(), ...cells]);
}
function table(...rows: PMNode[]): PMNode {
  return schema.nodes.table.create({ columnWidths: [] }, [line(), ...rows]);
}
function doc(...blocks: PMNode[]): PMNode {
  return schema.nodes.doc.create(null, blocks);
}

function stateWith(document: PMNode): EditorState {
  return EditorState.create({ schema, doc: document, plugins: [invariantPipeline(registry)] });
}

function columnsOf(document: PMNode): PMNode[] {
  const tc = document.firstChild!;
  const cols: PMNode[] = [];
  tc.forEach((child) => {
    if (child.type.name === 'columnGroup') cols.push(child);
  });
  return cols;
}

function leftBlockRange(document: PMNode): { from: number; to: number } {
  let range: { from: number; to: number } | null = null;
  document.descendants((node, pos) => {
    if (range) return false;
    if (node.type.name === 'columnGroup') {
      const first = blockChildrenOf(node)[0];
      if (first) {
        const blockPos = pos + 1 + node.firstChild!.nodeSize;
        range = { from: blockPos, to: blockPos + first.nodeSize };
      }
      return false;
    }
    return true;
  });
  return range!;
}

describe('column-never-empty invariant', () => {
  it('re-seeds an empty Text block when a cell loses its last block child', () => {
    const state = stateWith(twoColumnDoc());
    const { from, to } = leftBlockRange(state.doc);
    const next = state.apply(state.tr.delete(from, to));

    const [left, right] = columnsOf(next.doc);
    const leftChildren = blockChildrenOf(left);
    expect(leftChildren).toHaveLength(1);
    expect(leftChildren[0].type.name).toBe('paragraph');
    expect(leftChildren[0].textContent).toBe('');
    expect(blockChildrenOf(right)).toHaveLength(1);
    expect(blockChildrenOf(right)[0].textContent).toBe('b');
  });

  it('does not touch a cell that still has a block after the edit', () => {
    const state = stateWith(twoColumnDoc());
    const { from } = leftBlockRange(state.doc);
    const next = state.apply(state.tr.insertText('x', from + 2));
    const [left] = columnsOf(next.doc);
    expect(blockChildrenOf(left)).toHaveLength(1);
    expect(blockChildrenOf(left)[0].textContent).toBe('xa');
  });

  it('leaves a non-column edit alone', () => {
    const before = doc(para('a'), para('b'));
    const state = stateWith(before);
    const next = state.apply(state.tr.insertText('z', 2));
    expect(next.doc.childCount).toBe(2);
    expect(next.doc.firstChild!.textContent).toBe('za');
  });

  it('registers exactly one column invariant, ordered before heading-bold', () => {
    const ids = registry.invariants.map((i) => i.id);
    expect(ids).toContain('column.neverEmpty');
    expect(ids.indexOf('column.neverEmpty')).toBeLessThan(ids.indexOf('heading.forceBold'));
  });
});

function twoColumnDoc(): PMNode {
  return doc(twoColumn(column(para('a')), column(para('b'))));
}

describe('split ratio for display', () => {
  it('keeps a resized ratio as the left lane share', () => {
    expect(displaySplitRatio(0.5725)).toBe(0.5725);
    expect(displaySplitRatio(0.517)).toBe(0.517);
  });

  it('centres a value that would collapse a lane', () => {
    expect(displaySplitRatio(0)).toBe(0.5);
    expect(displaySplitRatio(1)).toBe(0.5);
    expect(displaySplitRatio(Number.NaN)).toBe(0.5);
    expect(displaySplitRatio(Number.POSITIVE_INFINITY)).toBe(0.5);
  });

  it('holds a lopsided ratio to a visible minimum on each side', () => {
    expect(displaySplitRatio(0.02)).toBe(0.1);
    expect(displaySplitRatio(0.98)).toBe(0.9);
  });
});

describe('two-column rendering', () => {
  function renderAttrs(ratio: number): Record<string, string> {
    const node = schema.nodes.twoColumn.create({ splitRatio: ratio }, [
      line(),
      column(para('a')),
      column(para('b')),
    ]);
    const out = schema.nodes.twoColumn.spec.toDOM!(node) as [string, Record<string, string>, number];
    return out[1];
  }

  it('drives the left lane width from the display ratio', () => {
    expect(renderAttrs(0.5725).style).toBe('--notes-split:0.5725');
  });

  it('normalizes the rendered ratio without touching the stored value', () => {
    const attrs = renderAttrs(0);
    expect(attrs.style).toBe('--notes-split:0.5');
    expect(attrs['data-split']).toBe('0');
  });
});

function insertFrom(document: PMNode): EditorState {
  const base = stateWith(document);
  const placed = base.apply(base.tr.setSelection(TextSelection.create(base.doc, 2)));
  let out = placed;
  insertTwoColumn(placed, (tr) => {
    out = placed.apply(tr);
  });
  return out;
}

describe('two-column slash creation', () => {
  it('replaces the block with a split holding an empty text block in each cell', () => {
    const next = insertFrom(doc(para('')));
    const tc = next.doc.firstChild!;
    expect(tc.type.name).toBe('twoColumn');
    for (const side of [1, 2]) {
      const cell = tc.child(side);
      expect(cell.type.name).toBe('columnGroup');
      const blocks = blockChildrenOf(cell);
      expect(blocks).toHaveLength(1);
      expect(blocks[0].type.name).toBe('paragraph');
      expect(lineText(blocks[0])).toBe('');
    }
    next.doc.check();
  });

  it('keeps the block identity and marks the split as menu-made', () => {
    const next = insertFrom(doc(para('', 'keepme')));
    const tc = next.doc.firstChild!;
    expect(tc.attrs.sid).toBe('keepme');
    expect((tc.attrs.meta as Record<string, unknown>).nativeTwoColumn).toBe(true);
  });

  it('lands the caret in the left cell', () => {
    const next = insertFrom(doc(para('')));
    const tc = next.doc.firstChild!;
    const leftBlock = blockChildrenOf(tc.child(1))[0];
    expect(next.selection.$from.parent).toBe(lineOf(leftBlock));
    expect(next.selection.$from.parentOffset).toBe(0);
  });

  it('refuses to nest, making no split from inside a cell', () => {
    const document = doc(twoColumn(column(para('L')), column(para('R'))));
    const base = stateWith(document);
    let leftPos = -1;
    base.doc.descendants((node, pos) => {
      if (leftPos >= 0) return false;
      if (node.type.name === 'paragraph' && lineText(node) === 'L') leftPos = pos + 2;
      return true;
    });
    const placed = base.apply(base.tr.setSelection(TextSelection.create(base.doc, leftPos)));
    let dispatched = false;
    insertTwoColumn(placed, () => {
      dispatched = true;
    });
    expect(dispatched).toBe(false);
  });

  it('refuses inside a table cell', () => {
    const document = doc(table(tableRow(tableCell('a'), tableCell('b'))));
    const base = stateWith(document);
    let cellPos = -1;
    base.doc.descendants((node, pos) => {
      if (cellPos >= 0) return false;
      if (node.type.name === 'tableCell') cellPos = pos + 2;
      return true;
    });
    const placed = base.apply(base.tr.setSelection(TextSelection.create(base.doc, cellPos)));
    let dispatched = false;
    insertTwoColumn(placed, () => {
      dispatched = true;
    });
    expect(dispatched).toBe(false);
    expect(placed.doc.firstChild!.type.name).toBe('table');
  });
});
