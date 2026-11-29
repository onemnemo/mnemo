import {
  Plugin,
  TextSelection,
  type Command,
  type EditorState,
  type Transaction,
} from 'prosemirror-state';
import { keydownHandler } from 'prosemirror-keymap';
import type { Node as PMNode, ResolvedPos } from 'prosemirror-model';
import { containerBlockNames, lineIsCaretTarget } from '../blocks/shared';
import { asOwnUndoStep } from '../history';

const NEVER_BARE: ReadonlySet<string> = new Set(['columnGroup', 'tableRow', 'tableCell']);

interface Cut {
  readonly from: number;
  readonly to: number;
}

function planCuts(node: PMNode, nodePos: number, from: number, to: number, out: Cut[]): void {
  node.forEach((child, offset) => {
    const start = nodePos + 1 + offset;
    const end = start + child.nodeSize;
    if (end <= from || start >= to) return;

    if (child.isTextblock) {
      const cutFrom = Math.max(from, start + 1);
      const cutTo = Math.min(to, end - 1);
      if (cutTo > cutFrom) out.push({ from: cutFrom, to: cutTo });
      return;
    }

    const covered = from <= start && end <= to;
    if (covered && !NEVER_BARE.has(child.type.name)) {
      out.push({ from: start, to: end });
      return;
    }
    planCuts(child, start, from, to, out);
  });
}

function endsCanJoin($from: ResolvedPos, $to: ResolvedPos): boolean {
  if ($from.depth < 2 || $to.depth < 2) return false;
  const shared = $from.sharedDepth($to.pos);
  for (const $end of [$from, $to]) {
    for (let depth = $end.depth - 1; depth > shared; depth--) {
      if (!joinable($end.node(depth))) return false;
    }
    if (!lineIsCaretTarget($end.node($end.depth - 1).type)) return false;
  }
  if (shared === $from.depth - 1 && !joinable($from.node(shared))) return false;
  return $from.parent.type === $to.parent.type;
}

function joinable(block: PMNode): boolean {
  return !NEVER_BARE.has(block.type.name) && !containerBlockNames.has(block.type.name);
}

export interface CrossBlockDelete {
  readonly tr: Transaction;
  /** Enter over the range splits only when the ends did not join. */
  readonly joined: boolean;
}

// ProseMirror's generic replace would move cells into the wrong block.
export function buildCrossBlockDelete(state: EditorState): CrossBlockDelete | null {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || sel.empty) return null;
  const { $from, $to } = sel;
  if (!$from.parent.isTextblock || !$to.parent.isTextblock) return null;
  if ($from.sameParent($to)) return null;

  if (endsCanJoin($from, $to)) {
    return { tr: state.tr.delete(sel.from, sel.to), joined: true };
  }

  const cuts: Cut[] = [];
  planCuts(state.doc, -1, sel.from, sel.to, cuts);
  const tr = state.tr;
  // Back to front so earlier positions stay valid.
  for (let i = cuts.length - 1; i >= 0; i--) tr.delete(cuts[i].from, cuts[i].to);
  tr.setSelection(TextSelection.create(tr.doc, sel.from));
  return { tr, joined: false };
}

export const deleteCrossBlockRange: Command = (state, dispatch) => {
  const result = buildCrossBlockDelete(state);
  if (!result) return false;
  if (dispatch) dispatch(asOwnUndoStep(result.tr.scrollIntoView()));
  return true;
};

export function crossBlockRangePlugin(): Plugin {
  return new Plugin({
    props: {
      handleKeyDown: keydownHandler({
        Backspace: deleteCrossBlockRange,
        Delete: deleteCrossBlockRange,
      }),
      handleTextInput(view, from, to, text) {
        const sel = view.state.selection;
        if (from !== sel.from || to !== sel.to) return false;
        const result = buildCrossBlockDelete(view.state);
        if (!result) return false;
        const tr = result.tr;
        tr.insertText(text, tr.selection.from);
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    },
  });
}
