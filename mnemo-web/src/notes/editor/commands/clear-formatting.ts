/**
 * Clear formatting: strips every mark from the selected text except the link, which is part of
 * what the words say rather than how they look. At a caret it ends the formats the next
 * character would inherit.
 */

import { TextSelection, type Command } from 'prosemirror-state';
import type { Mark, MarkType } from 'prosemirror-model';
import { asOwnUndoStep } from '../history';
import { clearStoredMarks } from '../marks/commands';

const KEPT = new Set(['link', 'noAutoLink']);

export const clearFormatting: Command = (state, dispatch) => {
  const selection = state.selection;
  if (!(selection instanceof TextSelection)) return false;
  if (selection.empty) return clearStoredMarks(state, dispatch);

  const found: { from: number; to: number; type: MarkType }[] = [];
  for (const { $from, $to } of selection.ranges) {
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (!node.isText) return true;
      const from = Math.max($from.pos, pos);
      const to = Math.min($to.pos, pos + node.nodeSize);
      node.marks.forEach((mark: Mark) => {
        if (!KEPT.has(mark.type.name)) found.push({ from, to, type: mark.type });
      });
      return false;
    });
  }
  if (found.length === 0) return false;
  if (dispatch) {
    const tr = state.tr;
    for (const { from, to, type } of found) tr.removeMark(from, to, type);
    dispatch(asOwnUndoStep(tr.scrollIntoView()));
  }
  return true;
};
