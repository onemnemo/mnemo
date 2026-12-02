import { EditorState, Selection, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { SlashEntry } from '../registry/build';
import type { Rect } from '../floating/position';
import type { EditorServices, SlashInsertContext } from '../registry/types';
import { asOwnUndoStep } from '../history';

export interface SymbolPickerRequest {
  readonly anchor: Rect;
  readonly prepare: (state: EditorState) => Transaction | null;
}

export const OPEN_SYMBOL_PICKER = 'mnemo-open-symbol-picker';

// Applying the staged transaction to the real state would run plugin hooks.
function detached(staged: Transaction): EditorState {
  return EditorState.create({ doc: staged.doc, selection: staged.selection });
}

function compose(base: Transaction, next: Transaction): Transaction {
  for (const step of next.steps) base.step(step);
  base.setSelection(Selection.fromJSON(base.doc, next.selection.toJSON()));
  if (next.getMeta(OPEN_SYMBOL_PICKER) === true) base.setMeta(OPEN_SYMBOL_PICKER, true);
  return base.scrollIntoView();
}

export function runRow(
  view: EditorView,
  entry: SlashEntry,
  services: EditorServices | undefined,
  initial: Transaction,
  restage: () => Transaction | null,
  onPickerRequest?: () => void,
): void {
  let staged: Transaction | null = initial;

  const dispatch = (tr: Transaction): void => {
    // A row that awaits a create can finish after the note was closed.
    if (view.isDestroyed) return;
    if (onPickerRequest && tr.getMeta(OPEN_SYMBOL_PICKER) === true) {
      staged = null;
      onPickerRequest();
      return;
    }
    // A pick is one undo step, which brings back the typed query.
    const whole = staged && tr.before.eq(staged.doc) ? compose(staged, tr) : tr;
    staged = null;
    view.dispatch(asOwnUndoStep(whole));
  };

  const context: SlashInsertContext | undefined = services
    ? {
        services,
        currentState: () => {
          staged = restage();
          return staged ? detached(staged) : view.state;
        },
      }
    : undefined;

  void entry.insert(detached(initial), dispatch, context);
}
