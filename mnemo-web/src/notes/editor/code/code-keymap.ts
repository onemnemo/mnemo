// Elsewhere the key is declined so focus traversal does not move the caret onto an editing control.

import { TextSelection, type Command, type EditorState, type Plugin } from 'prosemirror-state';
import { keymap } from 'prosemirror-keymap';

const INDENT = '  ';

interface SourceSelection {
  readonly start: number;
  readonly from: number;
  readonly to: number;
  /** An inline atom counts as one character so offsets match the document. */
  readonly text: string;
}

function sourceSelection(state: EditorState): SourceSelection | null {
  const sel = state.selection;
  if (!(sel instanceof TextSelection)) return null;
  const { $from, $to } = sel;
  const line = $from.parent;
  // Reads the code flag from the node type so a new source block type is covered.
  if (!line.type.spec.code || $to.parent !== line) return null;
  return {
    start: $from.start(),
    from: $from.parentOffset,
    to: $to.parentOffset,
    text: line.textBetween(0, line.content.size, undefined, '.'),
  };
}

function coveredLineStarts(sel: SourceSelection): number[] {
  const starts: number[] = [];
  let at = sel.from === 0 ? 0 : sel.text.lastIndexOf('\n', sel.from - 1) + 1;
  for (;;) {
    starts.push(at);
    const next = sel.text.indexOf('\n', at);
    if (next < 0 || next >= sel.to) return starts;
    at = next + 1;
  }
}

function indentWidthAt(text: string, at: number): number {
  if (text[at] === '\t') return 1;
  let width = 0;
  while (width < INDENT.length && text[at + width] === ' ') width++;
  return width;
}

export const indentCodeLine: Command = (state, dispatch) => {
  const sel = sourceSelection(state);
  if (!sel) return false;
  if (dispatch) {
    const tr = state.tr;
    if (sel.from === sel.to) tr.insertText(INDENT, sel.start + sel.from);
    // Back to front so the positions still ahead of an insert stay valid.
    else for (const at of coveredLineStarts(sel).reverse()) tr.insertText(INDENT, sel.start + at);
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const outdentCodeLine: Command = (state, dispatch) => {
  const sel = sourceSelection(state);
  if (!sel) return false;
  const cuts = coveredLineStarts(sel)
    .map((at) => ({ at, width: indentWidthAt(sel.text, at) }))
    .filter((cut) => cut.width > 0);
  // Claimed even with nothing to remove so the browser does not move focus off the caret.
  if (dispatch && cuts.length > 0) {
    const tr = state.tr;
    for (const cut of cuts.reverse()) {
      tr.delete(sel.start + cut.at, sel.start + cut.at + cut.width);
    }
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export function codeKeyBindings(): Record<string, Command> {
  return { Tab: indentCodeLine, 'Shift-Tab': outdentCodeLine };
}

/** It answers only inside a source line so a keymap below it can use Tab elsewhere. */
export function codeKeymap(): Plugin {
  return keymap(codeKeyBindings());
}
