// apply returns every transaction including plugin appends. One edit then counts once.

import type { EditorState, Transaction } from 'prosemirror-state';

/** Set on a transaction that only marks blocks, so a note that is still loading does not load the rest at once for it. */
export const KEEPS_LOADING = 'keepsLoading';

export interface AppliedChange {
  readonly state: EditorState;
  readonly transactions: readonly Transaction[];
}

export interface EditorHandle {
  readonly state: EditorState;
  apply(tr: Transaction): AppliedChange;
  destroy(): void;
}

// A live view must call applyTransaction and view.updateState because view.dispatch drops appended transactions.
export function createHeadlessHandle(initial: EditorState): EditorHandle {
  let state = initial;
  let alive = true;

  return {
    get state() {
      return state;
    },

    apply(tr: Transaction): AppliedChange {
      if (!alive) throw new Error('This editor handle has been destroyed.');
      const applied = state.applyTransaction(tr);
      state = applied.state;
      return { state: applied.state, transactions: applied.transactions };
    },

    destroy(): void {
      alive = false;
    },
  };
}
