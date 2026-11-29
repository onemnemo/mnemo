// Calling either release or restore after the first is a no-op.

import { Selection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

export interface TransientFocusScope {
  release(): void;
  restore(): void;
}

// Lets the module be unit tested without a live EditorView.
export interface FocusableEditor {
  readonly state: EditorView['state'];
  dispatch: EditorView['dispatch'];
  focus: EditorView['focus'];
}

export function openTransientFocus(view: FocusableEditor): TransientFocusScope {
  const snapshot: unknown = view.state.selection.toJSON();
  let settled = false;

  return {
    release(): void {
      settled = true;
    },
    restore(): void {
      if (settled) return;
      settled = true;

      try {
        const selection = Selection.fromJSON(view.state.doc, snapshot);
        if (!selection.eq(view.state.selection)) {
          view.dispatch(view.state.tr.setSelection(selection));
        }
      } catch {
      }
      view.focus();
    },
  };
}
