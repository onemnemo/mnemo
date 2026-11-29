// The only way a paste reaches the document. Placement follows the caret and selection and never the clipboard source.

import { Fragment, Slice, type Schema } from 'prosemirror-model';
import { Selection, type EditorState, type Transaction } from 'prosemirror-state';

import type { BlockRegistry } from '../editor/registry/build';
import { blockContext } from '../editor/commands/structure';
import { buildCrossBlockDelete } from '../editor/commands/range-delete';
import { getBlockSelection } from '../selection/block-selection-plugin';
import { placeBlockRun, replaceSelectedBlocks } from './place-blocks';

// The blocks shape splits the run in as siblings and merge joins the line at the caret.
export type PasteShape = 'blocks' | 'merge';

export function placePaste(
  state: EditorState,
  content: Slice,
  shape: PasteShape,
  registry: BlockRegistry,
): Transaction {
  const { selected } = getBlockSelection(state);
  if (selected.size > 0) {
    const replaced = replaceSelectedBlocks(state, asBlockRun(state.schema, content), registry, selected);
    if (replaced) return replaced;
  }
  const crossBlock = buildCrossBlockDelete(state);
  if (crossBlock) return placeAfterDelete(state, crossBlock.tr, content, shape, registry);
  if (inSourceLine(state)) return state.tr.insertText(textOf(content));
  if (shape === 'blocks' || (isBlockRun(content) && inTableCell(state))) {
    return placeBlockRun(state, content);
  }
  return state.tr.replaceSelection(content);
}

// Both steps go into one transaction so the paste is one undo step.
function placeAfterDelete(
  state: EditorState,
  deletion: Transaction,
  content: Slice,
  shape: PasteShape,
  registry: BlockRegistry,
): Transaction {
  const applied = state.applyTransaction(deletion);
  const placed = placePaste(applied.state, content, shape, registry);
  const tr = state.tr;
  for (const transaction of applied.transactions) {
    for (const step of transaction.steps) tr.step(step);
  }
  for (const step of placed.steps) tr.step(step);
  return tr.setSelection(Selection.fromJSON(tr.doc, placed.selection.toJSON()));
}

export function inSourceLine(state: EditorState): boolean {
  return state.selection.$from.parent.type.name === 'codeLine';
}

function inTableCell(state: EditorState): boolean {
  return blockContext(state)?.block.type.name === 'tableCell';
}

const isBlockRun = (content: Slice): boolean => content.content.firstChild?.isBlock === true;

function textOf(content: Slice): string {
  return content.content.textBetween(0, content.content.size, '\n');
}

// Replacing selected blocks inserts blocks so an inline run needs a block of its own.
function asBlockRun(schema: Schema, content: Slice): Slice {
  if (isBlockRun(content)) return content;
  const line = schema.nodes.line.create(null, content.content);
  return new Slice(Fragment.from(schema.nodes.paragraph.create(null, line)), 0, 0);
}
