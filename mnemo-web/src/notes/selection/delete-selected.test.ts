// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';

import { createEditorSchema } from '../editor/schema';
import { coveredBlockRanges, buildDeleteSelected } from './delete-selected';

const { schema, registry } = createEditorSchema();

const line = (text?: string) => schema.nodes.line.create(null, text ? schema.text(text) : null);
const para = (text: string, sid: string) => schema.nodes.paragraph.create({ sid, id: sid }, line(text));
const tableCell = (text: string, sid: string) => schema.nodes.tableCell.create({ sid, id: sid }, line(text));
const tableRow = (...cells: PMNode[]) => schema.nodes.tableRow.create(null, [line(), ...cells]);
const table = (...rows: PMNode[]) => schema.nodes.table.create({ columnWidths: [] }, [line(), ...rows]);
const docOf = (...blocks: PMNode[]) => schema.nodes.doc.create(null, blocks);

describe('coveredBlockRanges', () => {
  it('deletes two ordinary leaves whole, the base case', () => {
    const doc = docOf(para('one', 's1'), para('two', 's2'), para('three', 's3'));
    const ranges = coveredBlockRanges(doc, registry, new Set(['s1', 's3']));
    expect(ranges.map((r) => doc.nodeAt(r.from)?.textContent)).toEqual(['one', 'three']);
  });

  it('never returns a bare row or cell range for a partial sweep through a table', () => {
    const doc = docOf(
      para('before', 'p1'),
      table(tableRow(tableCell('a', 'c1'), tableCell('b', 'c2'))),
      para('after', 'p2'),
    );
    const ranges = coveredBlockRanges(doc, registry, new Set(['p1', 'c1']));

    expect(ranges).toHaveLength(1);
    expect(doc.nodeAt(ranges[0].from)?.type.name).toBe('paragraph');
    expect(doc.nodeAt(ranges[0].from)?.textContent).toBe('before');
  });

  it('deletes a fully covered table whole, every cell in the selection', () => {
    const doc = docOf(
      para('before', 'p1'),
      table(tableRow(tableCell('a', 'c1'), tableCell('b', 'c2'))),
    );
    const ranges = coveredBlockRanges(doc, registry, new Set(['c1', 'c2']));
    expect(ranges).toHaveLength(1);
    expect(doc.nodeAt(ranges[0].from)?.type.name).toBe('table');
  });

  it('leaves a table alone even when every cell of one row, but not the other, is covered', () => {
    const doc = docOf(
      table(
        tableRow(tableCell('a', 'c1'), tableCell('b', 'c2')),
        tableRow(tableCell('c', 'c3'), tableCell('d', 'c4')),
      ),
    );
    const ranges = coveredBlockRanges(doc, registry, new Set(['c1', 'c2']));
    expect(ranges).toHaveLength(0);
  });
});

describe('buildDeleteSelected against a table', () => {
  it('leaves a table untouched when the selection only grazes it', async () => {
    const { EditorState } = await import('prosemirror-state');
    const doc = docOf(
      para('before', 'p1'),
      table(tableRow(tableCell('a', 'c1'), tableCell('b', 'c2'))),
      para('after', 'p2'),
    );
    const state = EditorState.create({ schema, doc });
    const tr = buildDeleteSelected(state, registry, new Set(['p1', 'c1']));
    expect(tr).not.toBeNull();
    const next = state.apply(tr!);

    expect(next.doc.childCount).toBe(2);
    const remainingTable = next.doc.child(0);
    expect(remainingTable.type.name).toBe('table');
    const row = remainingTable.child(1);
    expect(row.childCount).toBe(3);
    expect(row.textContent).toBe('ab');
  });
});
