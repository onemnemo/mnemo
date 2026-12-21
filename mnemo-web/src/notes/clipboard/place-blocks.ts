// ProseMirror's replaceSelection would merge a closed block into the caret's line so placement is explicit here.

import { Fragment, Slice, type Node as PMNode, type Schema } from 'prosemirror-model';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';

import type { BlockRegistry } from '../editor/registry/build';
import { blockChildrenOf, containerBlockNames, lineOf } from '../editor/blocks/shared';
import { blockContext, isContentVisuallyEmpty } from '../editor/commands/structure';
import { coveredBlockRanges } from '../selection/delete-selected';

export function placeBlockRun(state: EditorState, slice: Slice): Transaction {
  const nodes: PMNode[] = [];
  slice.content.forEach((node) => nodes.push(node));
  if (nodes.length === 0) return state.tr;

  const ctx = blockContext(state);
  const sel = state.selection;
  const spansBlocks = !sel.empty && !sel.$from.sameParent(sel.$to);
  if (!ctx) return state.tr.replaceSelection(slice);

  // A selection across blocks is replaced explicitly. Pasted types then stay clean.
  if (spansBlocks) {
    return replaceSpanningSelection(state, nodes) ?? state.tr.replaceSelection(slice);
  }
  if (containerBlockNames.has(ctx.block.type.name)) {
    return state.tr.replaceSelection(slice);
  }
  // A table cell holds one run of prose. The blocks are joined as inline text.
  if (ctx.block.type.name === 'tableCell') {
    return state.tr.replaceSelection(inlineRun(state.schema, nodes));
  }

  const { block, blockPos, line } = ctx;
  const fromOff = sel.$from.parentOffset;
  const toOff = sel.empty ? fromOff : sel.$to.parentOffset;
  const before = line.content.cut(0, fromOff);
  const after = line.content.cut(toOff);
  const collapsed = sel.empty;

  if (collapsed && isContentVisuallyEmpty(line.content) && isBlankLineBlock(block)) {
    const tr = state.tr.replaceWith(blockPos, blockPos + block.nodeSize, nodes);
    return caretAfterRun(tr, blockPos, nodes);
  }

  if (collapsed && fromOff === 0) {
    const tr = state.tr.insert(blockPos, nodes);
    return caretAfterRun(tr, blockPos, nodes);
  }

  if (collapsed && fromOff === line.content.size) {
    const at = blockPos + block.nodeSize;
    const tr = state.tr.insert(at, nodes);
    return caretAfterRun(tr, at, nodes);
  }

  const schema = state.schema;
  const lineContentStart = blockPos + 2;
  const lineContentEnd = lineContentStart + line.content.size;
  const blockEnd = blockPos + block.nodeSize;

  // Only what moves is deleted, so a caret in the part that stays keeps its place.
  const tr = state.tr.delete(lineContentStart + fromOff, lineContentEnd);
  const gap = blockEnd - (line.content.size - before.size);
  const trailing = isContentVisuallyEmpty(after)
    ? []
    : [schema.nodes.paragraph.create(null, schema.nodes.line.create(null, after))];
  tr.insert(gap, [...nodes, ...trailing]);
  return caretAfterRun(tr, gap, nodes);
}

const blankLineBlocks: ReadonlySet<string> = new Set([
  'paragraph',
  'heading',
  'quote',
  'bulletItem',
  'numberedItem',
  'checklistItem',
]);

function isBlankLineBlock(block: PMNode): boolean {
  // Replacing a block removes its children. Only a line with no nested blocks is replaced.
  return blankLineBlocks.has(block.type.name) && block.childCount === 1;
}

function inlineRun(schema: Schema, nodes: readonly PMNode[]): Slice {
  const inline: PMNode[] = [];
  const blocks: PMNode[] = [];
  const visit = (node: PMNode) => {
    blocks.push(node);
    blockChildrenOf(node).forEach(visit);
  };
  nodes.forEach(visit);

  blocks.forEach((node, index) => {
    if (index > 0) inline.push(schema.text('\n'));
    lineOf(node)?.content.forEach((child) => inline.push(child));
  });
  return new Slice(Fragment.fromArray(inline), 0, 0);
}

function caretAfterRun(tr: Transaction, runStart: number, nodes: readonly PMNode[]): Transaction {
  const runEnd = runStart + nodes.reduce((size, node) => size + node.nodeSize, 0);
  return tr.setSelection(TextSelection.near(tr.doc.resolve(runEnd), -1));
}

function replaceSpanningSelection(state: EditorState, nodes: readonly PMNode[]): Transaction | null {
  if (nodes.length === 0) return null;
  const { $from, $to } = state.selection;
  // Both ends must be a `line` directly under a top-level block.
  if ($from.depth !== 2 || $to.depth !== 2) return null;
  if ($from.parent.type.name !== 'line' || $to.parent.type.name !== 'line') return null;

  const fromBlock = $from.node(1);
  const toBlock = $to.node(1);
  const outOfScope = (name: string) => containerBlockNames.has(name) || name === 'image';
  if (outOfScope(fromBlock.type.name) || outOfScope(toBlock.type.name)) return null;

  const schema = state.schema;
  const fromBlockPos = $from.before(1);
  const toBlockEnd = $to.after(1);
  const head = $from.parent.content.cut(0, $from.parentOffset);
  const tail = $to.parent.content.cut($to.parentOffset);

  const rebuilt: PMNode[] = [];
  const keepHead = !isContentVisuallyEmpty(head);
  if (keepHead) {
    rebuilt.push(fromBlock.type.create(fromBlock.attrs, schema.nodes.line.create(null, head)));
  }
  rebuilt.push(...nodes);
  if (!isContentVisuallyEmpty(tail)) {
    rebuilt.push(schema.nodes.paragraph.create(null, schema.nodes.line.create(null, tail)));
  }

  const tr = state.tr.replaceWith(fromBlockPos, toBlockEnd, rebuilt);
  const runStart = keepHead ? fromBlockPos + rebuilt[0].nodeSize : fromBlockPos;
  return caretAfterRun(tr, runStart, nodes);
}

export function replaceSelectedBlocks(
  state: EditorState,
  slice: Slice,
  registry: BlockRegistry,
  selected: ReadonlySet<string>,
): Transaction | null {
  const nodes: PMNode[] = [];
  slice.content.forEach((node) => nodes.push(node));
  if (nodes.length === 0) return null;

  const ranges = coveredBlockRanges(state.doc, registry, selected);
  if (ranges.length === 0) return null;

  const tr = state.tr;
  // Trailing ranges go back to front so earlier positions stay valid.
  // A replace that empties the document would let the schema auto-fill a stray paragraph.
  for (let i = ranges.length - 1; i >= 1; i--) {
    tr.delete(ranges[i].from, ranges[i].to);
  }
  tr.replaceWith(ranges[0].from, ranges[0].to, nodes);
  return caretAfterRun(tr, ranges[0].from, nodes);
}
