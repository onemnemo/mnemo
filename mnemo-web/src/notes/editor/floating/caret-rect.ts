import type { EditorView } from 'prosemirror-view';

import type { Rect } from './position';

// Returns null when the view cannot place the caret. That happens when detached or without layout.
export function caretRect(view: EditorView): Rect | null {
  try {
    const { top, bottom, left, right } = view.coordsAtPos(view.state.selection.from);
    return { top, bottom, left, right };
  } catch {
    return null;
  }
}
