import type { EditorView } from 'prosemirror-view';

import type { Rect } from './position';

/** The box of the caret, or null when the view cannot place it (detached, or no layout). */
export function caretRect(view: EditorView): Rect | null {
  try {
    const { top, bottom, left, right } = view.coordsAtPos(view.state.selection.from);
    return { top, bottom, left, right };
  } catch {
    return null;
  }
}
