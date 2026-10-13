// Makes the editor refuse edits while `readOnly` holds; the view may already be destroyed by a remount.

import { useEffect } from 'react';
import type { EditorView } from 'prosemirror-view';

export function useReadOnly(view: EditorView | null, readOnly: boolean): void {
  useEffect(() => {
    if (!view || !readOnly) return;
    view.setProps({ editable: () => false });
    return () => {
      if (!view.isDestroyed) view.setProps({ editable: () => true });
    };
  }, [view, readOnly]);
}
