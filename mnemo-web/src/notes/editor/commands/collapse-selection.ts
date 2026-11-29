// Mounted below find and the block keys which answer Escape first.

import { keymap } from 'prosemirror-keymap';
import { TextSelection, type Command, type Plugin } from 'prosemirror-state';

export const collapseTextSelection: Command = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || sel.empty) return false;
  if (dispatch) {
    dispatch(state.tr.setSelection(TextSelection.create(state.doc, sel.head)).scrollIntoView());
  }
  return true;
};

export function collapseSelectionKeymap(): Plugin {
  return keymap({ Escape: collapseTextSelection });
}
