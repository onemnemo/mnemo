import { closeHistory } from 'prosemirror-history';
import { Plugin, PluginKey, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

const boundaryKey = new PluginKey<boolean>('mnemo-history-boundary');

// ProseMirror tags transactions from a UI gesture with the uiEvent meta.
const BOUNDARY_UI_EVENTS: ReadonlySet<unknown> = new Set(['paste', 'cut', 'drop']);

export function asOwnUndoStep(tr: Transaction): Transaction {
  return closeHistory(tr).setMeta(boundaryKey, true);
}

function isBoundary(tr: Transaction): boolean {
  if (tr.getMeta(boundaryKey) === true) return true;
  return BOUNDARY_UI_EVENTS.has(tr.getMeta('uiEvent'));
}

// Paste and cut and drop close the group here before ProseMirror runs them.
function closeBeforeEvent(view: EditorView): boolean {
  view.dispatch(closeHistory(view.state.tr));
  return false;
}

// Mount after the history plugin.
export function historyBoundaryPlugin(): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        paste: closeBeforeEvent,
        cut: closeBeforeEvent,
        drop: closeBeforeEvent,
      },
    },
    appendTransaction(trs, _oldState, newState) {
      return trs.some(isBoundary) ? closeHistory(newState.tr) : null;
    },
  });
}
