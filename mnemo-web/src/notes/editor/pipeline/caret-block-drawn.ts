import { Plugin, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';

// Their own containment rules apply, and a mark that changes along with a deletion would rebuild them.
const UNMARKED = new Set(['table', 'database']);

function decorate(state: EditorState): DecorationSet | null {
  const { $head } = state.selection;
  if ($head.depth === 0 || UNMARKED.has($head.node(1).type.name)) return null;
  return DecorationSet.create(state.doc, [
    Decoration.node($head.before(1), $head.after(1), { class: 'notes-caret-block' }),
  ]);
}

// A block that content-visibility skips is not rendered, and a new block is skipped until its first frame. Chromium puts text typed into it beside the line instead of inside, so the block with the caret opts out.
export function caretBlockDrawnPlugin(): Plugin {
  return new Plugin({ props: { decorations: decorate } });
}
