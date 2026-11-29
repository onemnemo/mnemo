import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

export const CAPTION_CARET_CLASS = 'notes-image-caption-caret';

export function imageCaptionCaretDecorations(state: EditorState): Decoration[] {
  const $from = state.selection.$from;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name !== 'image') continue;
    const pos = $from.before(depth);
    return [Decoration.node(pos, pos + node.nodeSize, { class: CAPTION_CARET_CLASS })];
  }
  return [];
}

interface CaptionCaretState {
  readonly pos: number | null;
  readonly set: DecorationSet;
}

function computeCaptionCaretState(state: EditorState): CaptionCaretState {
  const decorations = imageCaptionCaretDecorations(state);
  return {
    pos: decorations.length > 0 ? decorations[0].from : null,
    set: DecorationSet.create(state.doc, decorations),
  };
}

const captionCaretKey = new PluginKey<CaptionCaretState>('notes-image-caption-caret');

export function captionCaretDecorationSet(state: EditorState): DecorationSet | undefined {
  return captionCaretKey.getState(state)?.set;
}

// Rebuilt only when the decorated figure moves since apply runs on every keystroke.
export function imageCaptionCaretPlugin(): Plugin<CaptionCaretState> {
  return new Plugin<CaptionCaretState>({
    key: captionCaretKey,
    state: {
      init: (_config, state) => computeCaptionCaretState(state),
      apply(tr, old, oldState, newState) {
        if (!tr.docChanged && oldState.selection.eq(newState.selection)) return old;
        const next = computeCaptionCaretState(newState);
        return next.pos === old.pos ? old : next;
      },
    },
    props: {
      decorations(this: Plugin<CaptionCaretState>, state: EditorState) {
        return this.getState(state)?.set;
      },
    },
  });
}
