// Without this a source line or table cell at the end of a note has no next position for the arrows.

import { TextSelection, type Command, type EditorState } from 'prosemirror-state';
import { asOwnUndoStep } from '../history';

function caretAtDocumentEnd(state: EditorState): boolean {
  const { $from } = state.selection;
  if (!$from.parent.isTextblock || $from.depth < 2) return false;
  if ($from.parentOffset !== $from.parent.content.size) return false;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.index(depth - 1) !== $from.node(depth - 1).childCount - 1) return false;
  }
  return true;
}

function enterLeavesABlockBelow(state: EditorState, split: Command): boolean {
  const { $from } = state.selection;
  const blockEnd = $from.after($from.depth - 1);
  const tailBefore = state.doc.content.size - blockEnd;
  let tailAfter = tailBefore;
  split(state, (tr) => {
    tailAfter = tr.doc.content.size - tr.mapping.map(blockEnd, -1);
  });
  return tailAfter > tailBefore;
}

export function escapeLastBlock(split: Command): Command {
  return (state, dispatch) => {
    const sel = state.selection;
    if (!(sel instanceof TextSelection) || !sel.empty) return false;
    if (!caretAtDocumentEnd(state)) return false;
    if (enterLeavesABlockBelow(state, split)) return false;

    if (dispatch) {
      const { paragraph, line } = state.schema.nodes;
      const at = state.doc.content.size;
      const tr = state.tr.insert(at, paragraph.create(null, line.create()));
      tr.setSelection(TextSelection.create(tr.doc, at + 2));
      dispatch(asOwnUndoStep(tr.scrollIntoView()));
    }
    return true;
  };
}
