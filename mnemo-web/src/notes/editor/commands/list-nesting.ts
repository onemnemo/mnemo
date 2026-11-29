// A sub-list is the block children after an item's line so neither command changes the schema.
// Each move is one undo step and keeps the node's id and sid.

import { keymap } from 'prosemirror-keymap';
import { chainCommands } from 'prosemirror-commands';
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { TextSelection, type Command, type EditorState, type Plugin, type Transaction } from 'prosemirror-state';
import { isListItem } from '../blocks/shared';
import { asOwnUndoStep } from '../history';
import { blockContext } from './caret-block';

export function indentTransaction(state: EditorState, pos: number, node: PMNode): Transaction | null {
  if (!isListItem(node)) return null;
  const prev = state.doc.resolve(pos).nodeBefore;
  if (!prev || !isListItem(prev)) return null;
  return nestUnderTransaction(state, pos, node, pos - prev.nodeSize);
}

export function nestUnderTransaction(
  state: EditorState,
  pos: number,
  node: PMNode,
  parentPos: number,
): Transaction | null {
  const parent = state.doc.nodeAt(parentPos);
  if (!isListItem(node) || !parent || !isListItem(parent)) return null;
  const end = pos + node.nodeSize;
  if (parentPos >= pos && parentPos < end) return null;
  const tr = state.tr.delete(pos, end);
  // Just inside the parent's closing token so the item becomes its last child.
  return tr.insert(tr.mapping.map(parentPos + parent.nodeSize - 1), node);
}

function indentedPos(pos: number): number {
  return pos - 1;
}

export function outdentTransaction(state: EditorState, pos: number, node: PMNode): Transaction | null {
  const $pos = state.doc.resolve(pos);
  if ($pos.depth < 1) return null;
  const parent = $pos.parent;
  if (!isListItem(parent)) return null;
  const parentPos = $pos.before($pos.depth);
  const index = $pos.index();

  const kept: PMNode[] = [];
  const trailing: PMNode[] = [];
  parent.forEach((child, _offset, i) => {
    if (i < index) kept.push(child);
    else if (i > index) trailing.push(child);
  });

  const shortened = parent.copy(Fragment.from(kept));
  const lifted = node.copy(node.content.append(Fragment.from(trailing)));
  return state.tr.replaceWith(parentPos, parentPos + parent.nodeSize, [shortened, lifted]);
}

function outdentedPos(pos: number): number {
  return pos + 1;
}

export function isNested(state: EditorState, pos: number): boolean {
  const $pos = state.doc.resolve(pos);
  return $pos.depth >= 1 && isListItem($pos.parent);
}

function moveUnderCaret(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  build: (pos: number, node: PMNode) => Transaction | null,
  landing: (pos: number) => number,
): boolean {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.$from.sameParent(sel.$to)) return false;
  const ctx = blockContext(state);
  if (!ctx) return false;
  const tr = build(ctx.blockPos, ctx.block);
  if (!tr) return false;
  if (dispatch) {
    const delta = landing(ctx.blockPos) - ctx.blockPos;
    tr.setSelection(TextSelection.create(tr.doc, sel.from + delta, sel.to + delta));
    dispatch(asOwnUndoStep(tr.scrollIntoView()));
  }
  return true;
}

export const indentListItem: Command = (state, dispatch) => {
  const ctx = blockContext(state);
  if (!ctx || !isListItem(ctx.block)) return false;
  moveUnderCaret(state, dispatch, (pos, node) => indentTransaction(state, pos, node), indentedPos);
  return true;
};

export const outdentListItem: Command = (state, dispatch) => {
  const ctx = blockContext(state);
  if (!ctx) return false;
  if (!isListItem(ctx.block) && !isNested(state, ctx.blockPos)) return false;
  moveUnderCaret(state, dispatch, (pos, node) => outdentTransaction(state, pos, node), outdentedPos);
  return true;
};

// The key is swallowed so focus does not move to another control.
const swallowTab: Command = () => true;

export function listNestingKeyBindings(): Record<string, Command> {
  return {
    Tab: chainCommands(indentListItem, swallowTab),
    'Shift-Tab': chainCommands(outdentListItem, swallowTab),
  };
}

export function listNestingKeymap(): Plugin {
  return keymap(listNestingKeyBindings());
}
