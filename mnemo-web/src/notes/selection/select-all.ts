import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';

export interface ContentRange {
  readonly from: number;
  readonly to: number;
}

export function blockContentRange(state: EditorState): ContentRange | null {
  const { $from, $to } = state.selection;
  if (!$from.parent.isTextblock || !$from.sameParent($to)) return null;
  return { from: $from.start(), to: $from.end() };
}

export function selectionCovers(state: EditorState, range: ContentRange): boolean {
  return state.selection.from <= range.from && state.selection.to >= range.to;
}

export function selectBlockContent(state: EditorState, range: ContentRange): Transaction {
  return state.tr.setSelection(TextSelection.create(state.doc, range.from, range.to));
}

/** A live block selection has already collapsed the text selection so the press takes the whole note. */
export function selectAllStage(
  state: EditorState,
  blockSelected: boolean,
): { readonly stage: 'block'; readonly range: ContentRange } | { readonly stage: 'document' } {
  if (blockSelected) return { stage: 'document' };
  const range = blockContentRange(state);
  if (range === null || selectionCovers(state, range)) return { stage: 'document' };
  return { stage: 'block', range };
}
