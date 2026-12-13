import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';

import type { BlockRegistry } from '../editor/registry/build';
import { blockChildrenOf, containerBlockNames } from '../editor/blocks/shared';
import { asOwnUndoStep } from '../editor/history/boundaries';

interface Range {
  readonly from: number;
  readonly to: number;
}

function isFullyCovered(node: PMNode, selected: ReadonlySet<string>): boolean {
  if (containerBlockNames.has(node.type.name)) {
    const children = blockChildrenOf(node);
    return children.length > 0 && children.every((child) => isFullyCovered(child, selected));
  }
  const sid = String(node.attrs.sid ?? '');
  return sid !== '' && selected.has(sid);
}

/** A table row or cell is never removed alone because a table changes shape only through its own commands. */
function planDeletions(
  node: PMNode,
  nodePos: number,
  registry: BlockRegistry,
  selected: ReadonlySet<string>,
): Range[] {
  const out: Range[] = [];
  node.forEach((child, offset) => {
    if (!registry.byNodeName.has(child.type.name)) return;
    const childPos = nodePos + 1 + offset;
    const neverBare =
      child.type.name === 'columnGroup' ||
      child.type.name === 'tableRow' ||
      child.type.name === 'tableCell';
    if (!neverBare && isFullyCovered(child, selected)) {
      out.push({ from: childPos, to: childPos + child.nodeSize });
    } else {
      out.push(...planDeletions(child, childPos, registry, selected));
    }
  });
  return out;
}

/** Shared with the clipboard so a copy takes the same units that delete removes. */
export function coveredBlockRanges(
  doc: PMNode,
  registry: BlockRegistry,
  selected: ReadonlySet<string>,
): readonly Range[] {
  if (selected.size === 0) return [];
  return planDeletions(doc, -1, registry, selected);
}

/** Each delete copies the list of blocks, so a run of neighbours goes in one. */
function joinAdjacent(ranges: readonly Range[]): Range[] {
  const out: Range[] = [];
  for (const range of ranges) {
    const last = out[out.length - 1];
    if (last && last.to === range.from) out[out.length - 1] = { from: last.from, to: range.to };
    else out.push(range);
  }
  return out;
}

export function buildDeleteSelected(
  state: EditorState,
  registry: BlockRegistry,
  selected: ReadonlySet<string>,
): Transaction | null {
  if (selected.size === 0) return null;
  const ranges = joinAdjacent(coveredBlockRanges(state.doc, registry, selected));
  if (ranges.length === 0) return null;

  const tr = state.tr;
  // Delete back to front to keep earlier positions valid.
  for (let i = ranges.length - 1; i >= 0; i--) {
    tr.delete(ranges[i].from, ranges[i].to);
  }

  if (tr.doc.childCount === 0) {
    const paragraph = state.schema.nodes.paragraph;
    const filled = paragraph?.createAndFill();
    if (filled) tr.insert(0, filled);
  }

  const at = Math.max(0, Math.min(ranges[0].from, tr.doc.content.size));
  tr.setSelection(TextSelection.near(tr.doc.resolve(at)));
  return asOwnUndoStep(tr);
}
