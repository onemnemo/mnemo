import type { Command, EditorState } from 'prosemirror-state';
import { asOwnUndoStep } from '../history';
import { blockContext, type BlockContext } from './caret-block';

function checklistAtCaret(state: EditorState): BlockContext | null {
  const ctx = blockContext(state);
  return ctx && ctx.block.type.name === 'checklistItem' ? ctx : null;
}

export function isChecklistItemChecked(state: EditorState): boolean {
  return checklistAtCaret(state)?.block.attrs.checked === true;
}

/** Returns false elsewhere so the chord keeps its other meaning. */
export const toggleChecklistItem: Command = (state, dispatch) => {
  const ctx = checklistAtCaret(state);
  if (!ctx) return false;
  if (dispatch) {
    const tr = state.tr.setNodeMarkup(ctx.blockPos, undefined, {
      ...ctx.block.attrs,
      checked: ctx.block.attrs.checked !== true,
    });
    dispatch(asOwnUndoStep(tr));
  }
  return true;
};
