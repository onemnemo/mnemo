import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { headerColumnsOf, headerRowsOf } from './model';
import { hasAttributeStep, spansToRebuild, staleIn } from '../pipeline/rebuild-spans';

const headerKey = new PluginKey<DecorationSet>('notes-table-headers');

export function tableHeaderDecorations(doc: PMNode, from = 0, to = doc.content.size): Decoration[] {
  const decos: Decoration[] = [];

  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock || node.isLeaf) return false;
    if (node.type.name !== 'table') return true;
    const headerRows = headerRowsOf(node);
    const headerColumns = headerColumnsOf(node);
    if (!headerRows.some(Boolean) && !headerColumns.some(Boolean)) return false;

    let rowIndex = -1;
    node.forEach((child, childOffset) => {
      if (child.type.name !== 'tableRow') return;
      rowIndex += 1;
      const row = rowIndex;
      const rowPos = pos + 1 + childOffset;
      let colIndex = -1;
      child.forEach((cell, cellOffset) => {
        if (cell.type.name !== 'tableCell') return;
        colIndex += 1;
        if (headerRows[row] !== true && headerColumns[colIndex] !== true) return;
        const cellPos = rowPos + 1 + cellOffset;
        decos.push(Decoration.node(cellPos, cellPos + cell.nodeSize, { class: 'notes-cell-head' }));
      });
    });
    // The schema never nests a table inside a table.
    return false;
  });

  return decos;
}

// Decoration only so it adds no undo step and does not dirty the note.
export function tableHeaderPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: headerKey,
    state: {
      init: (_config, state) => DecorationSet.create(state.doc, tableHeaderDecorations(state.doc)),
      apply(tr, old, _oldState, newState) {
        if (!tr.docChanged) return old;
        if (hasAttributeStep(tr)) return DecorationSet.create(newState.doc, tableHeaderDecorations(newState.doc));
        let next = old.map(tr.mapping, newState.doc);
        for (const span of spansToRebuild(newState.doc, tr)) {
          next = next.remove(staleIn(next, span));
          next = next.add(newState.doc, tableHeaderDecorations(newState.doc, span.from, span.to));
        }
        return next;
      },
    },
    props: {
      decorations(this: Plugin<DecorationSet>, state: EditorState) {
        return this.getState(state);
      },
    },
  });
}
