import type { ResolvedPos } from 'prosemirror-model';
import { Plugin, PluginKey, Selection, TextSelection, type EditorState } from 'prosemirror-state';
import { lineIsCaretTarget } from '../blocks/shared';

export function inCaretlessLine($pos: ResolvedPos): boolean {
  if ($pos.depth < 1 || !$pos.parent.isTextblock) return false;
  const owner = $pos.node($pos.depth - 1);
  // The line is always the owner's first child.
  return !lineIsCaretTarget(owner.type) && $pos.index($pos.depth - 1) === 0;
}

// Returns null only if no real line exists. A non-empty document cannot produce that.
function escapeCaretlessLine(
  state: EditorState,
  $from: ResolvedPos,
  bias: 1 | -1,
): Selection | null {
  let $pos = $from;
  let dir = bias;
  // The cap guards against unforeseen shapes.
  for (let guard = 0; guard < 64; guard++) {
    const boundary = dir > 0 ? $pos.after($pos.depth) : $pos.before($pos.depth);
    const found = Selection.findFrom(state.doc.resolve(boundary), dir, true);
    if (!found) {
      dir = dir > 0 ? -1 : 1;
      continue;
    }
    if (!inCaretlessLine(found.$head)) return found;
    $pos = found.$head;
  }
  return null;
}

const guardKey = new PluginKey('notes-container-caret');

// A container's line is hidden by CSS and a payload block such as a divider has no editable line content.
// Both ends are checked since a forward range can keep $from in such a line.
export function containerCaretGuard(): Plugin {
  return new Plugin({
    key: guardKey,
    appendTransaction(_transactions, oldState, newState) {
      const sel = newState.selection;
      const headStuck = inCaretlessLine(sel.$head);
      const anchorStuck = inCaretlessLine(sel.$anchor);
      if (!headStuck && !anchorStuck) return null;

      // A fresh click has no travel and falls forward.
      const headBias: 1 | -1 = sel.head >= oldState.selection.head ? 1 : -1;
      const head = headStuck ? escapeCaretlessLine(newState, sel.$head, headBias) : null;
      if (headStuck && !head) return null;
      if (sel.empty) return head ? newState.tr.setSelection(head) : null;

      // The anchor escapes towards the head so the range covers the content between the ends.
      const anchorBias: 1 | -1 = sel.head >= sel.anchor ? 1 : -1;
      const anchor = anchorStuck ? escapeCaretlessLine(newState, sel.$anchor, anchorBias) : null;
      if (anchorStuck && !anchor) return null;

      const fixed = TextSelection.between(
        anchor ? anchor.$head : sel.$anchor,
        head ? head.$head : sel.$head,
      );
      // Give up rather than loop if between normalizes into a caret-less line.
      if (inCaretlessLine(fixed.$head) || inCaretlessLine(fixed.$anchor)) return null;
      return newState.tr.setSelection(fixed);
    },
  });
}
