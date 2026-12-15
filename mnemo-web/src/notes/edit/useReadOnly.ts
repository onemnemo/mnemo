// Makes the editor refuse edits while `readOnly` is set. A remount may already have destroyed the view.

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
