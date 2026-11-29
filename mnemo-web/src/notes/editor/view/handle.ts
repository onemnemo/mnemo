import type { EditorView } from 'prosemirror-view';
import type { EditorState } from 'prosemirror-state';
import type { AppliedChange, EditorHandle } from '../../authority/handle';

export function createViewHandle(view: EditorView): EditorHandle {
  let alive = true;
  let last: EditorState | null = null;

  return {
    get state() {
      // After teardown the last state is returned so a final save can still read the document.
      return alive ? view.state : last!;
    },

    apply(tr): AppliedChange {
      if (!alive) throw new Error('This editor handle has been destroyed.');
      const applied = view.state.applyTransaction(tr);
      view.updateState(applied.state);
      return { state: applied.state, transactions: applied.transactions };
    },

    destroy(): void {
      // EditorView destroy is not safe to call twice so this is idempotent.
      if (!alive) return;
      alive = false;
      last = view.state;
      view.destroy();
    },
  };
}
