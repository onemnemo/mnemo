/**
 * Runs a slash row against a staged edit, so the edit and the row are one undo
 * step. The typed menu stages the removal of `/query`, the insert menu stages
 * an empty paragraph under a block, and the row then sees a line with nothing
 * of the menu left in it.
 */

import { EditorState, Selection, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { SlashEntry } from '../registry/build';
import type { Rect } from '../floating/position';
import type { EditorServices, SlashInsertContext } from '../registry/types';
import { asOwnUndoStep } from '../history';

/** What a menu hands the symbol picker when a row asks for it, so the picker can place the pick itself. */
export interface SymbolPickerRequest {
  readonly anchor: Rect;
  /** Builds the edit the pick is added to, or null when its place is gone. */
  readonly prepare: (state: EditorState) => Transaction | null;
}

/** Meta a row sets on its transaction to ask for the symbol picker once the edit has landed. */
export const OPEN_SYMBOL_PICKER = 'mnemo-open-symbol-picker';

/**
 * A state holding the document as `staged` leaves it, for a row to build its
 * step against. Plugin-free on purpose: applying the staged transaction
 * through the real state would run every plugin's append hook and could add
 * steps the row's transaction then no longer lines up with.
 */
function detached(staged: Transaction): EditorState {
  return EditorState.create({ doc: staged.doc, selection: staged.selection });
}

/** Appends `next`'s steps and selection to `base`, whose document `next` was built on. */
function compose(base: Transaction, next: Transaction): Transaction {
  for (const step of next.steps) base.step(step);
  base.setSelection(Selection.fromJSON(base.doc, next.selection.toJSON()));
  if (next.getMeta(OPEN_SYMBOL_PICKER) === true) base.setMeta(OPEN_SYMBOL_PICKER, true);
  return base.scrollIntoView();
}

/**
 * @param initial the staged edit the row is built on
 * @param restage rebuilds that edit against the live document, for a row that awaits
 * @param onPickerRequest takes over when the row only asks for the symbol picker, so nothing is dispatched
 */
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
    if (onPickerRequest && tr.getMeta(OPEN_SYMBOL_PICKER) === true) {
      staged = null;
      onPickerRequest();
      return;
    }
    // One pick is one undo step, so a single press takes the block type back
    // and leaves the typed query there to be corrected.
    const whole = staged && tr.before.eq(staged.doc) ? compose(staged, tr) : tr;
    staged = null;
    view.dispatch(asOwnUndoStep(whole));
  };

  const context: SlashInsertContext | undefined = services
    ? {
        services,
        // A row that awaits something builds its step against the document as
        // it is when it returns, with the staged edit rebuilt on that document.
        currentState: () => {
          staged = restage();
          return staged ? detached(staged) : view.state;
        },
      }
    : undefined;

  void entry.insert(detached(initial), dispatch, context);
}
