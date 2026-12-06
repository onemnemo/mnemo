import { chainCommands } from 'prosemirror-commands';
import { keydownHandler } from 'prosemirror-keymap';
import type { Node as PMNode } from 'prosemirror-model';
import {
  Plugin,
  Selection,
  TextSelection,
  type Command,
  type EditorState,
  type Transaction,
} from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';

import { asOwnUndoStep } from '../editor/history';
import { blockChildrenOf, containerBlockNames, lineIsCaretTarget } from '../editor/blocks/shared';
import {
  blockContext,
  followingLineBlock,
  precedingLineBlock,
} from '../editor/commands/structure';
import type { BlockRegistry } from '../editor/registry/build';
import { clearBlockSelection, getBlockSelection, setBlockSelection } from './block-selection-plugin';
import { applyGrip } from './grip-selection';
import { GapCursor, findGapFrom, gapCursorValid, gapSearchStart } from './gap-cursor';

interface Neighbour {
  readonly node: PMNode;
  readonly pos: number;
}

/** Backspace reaches the block above only from a paragraph because other blocks de-format first. */
function reachesNeighbour(block: PMNode, dir: 1 | -1): boolean {
  const name = block.type.name;
  if (dir < 0) return name === 'paragraph';
  return !containerBlockNames.has(name) && name !== 'tableCell' && name !== 'image';
}

function linelessNeighbour(state: EditorState, dir: 1 | -1): Neighbour | null {
  const sel = state.selection;

  if (sel instanceof GapCursor) {
    const node = dir > 0 ? sel.$head.nodeAfter : sel.$head.nodeBefore;
    if (!node || lineIsCaretTarget(node.type)) return null;
    return { node, pos: dir > 0 ? sel.head : sel.head - node.nodeSize };
  }

  if (!(sel instanceof TextSelection) || !sel.empty) return null;
  const ctx = blockContext(state);
  if (!ctx || !reachesNeighbour(ctx.block, dir)) return null;
  if (dir > 0 && ctx.offset !== ctx.line.content.size) return null;
  if (dir < 0 && ctx.offset !== 0) return null;

  const target =
    dir > 0 ? followingLineBlock(state.doc, ctx) : precedingLineBlock(state.doc, ctx.blockPos);
  return target && !lineIsCaretTarget(target.node.type) ? target : null;
}

function selectNeighbour(registry: BlockRegistry, dir: 1 | -1): Command {
  return (state, dispatch, view) => {
    const target = linelessNeighbour(state, dir);
    if (!target) return false;
    const current = getBlockSelection(state);
    const next = applyGrip(state.doc, registry, current, target.pos, target.node, 'select');
    if (next.selected.size === 0) return false;
    if (dispatch && view) setBlockSelection(view, next);
    return true;
  };
}

/**
 * ArrowUp and ArrowDown beside a database. Its line holds no caret, so the browser would carry the
 * caret over the whole table. The first press at the edge of the line selects the database block
 * and the next one steps past it.
 */
function arrowAcrossDatabase(registry: BlockRegistry, dir: 1 | -1): Command {
  const towards = dir > 0 ? 'down' : 'up';
  return (state, dispatch, view) => {
    const sel = state.selection;
    if (!view || !(sel instanceof TextSelection) || !sel.empty) return false;
    const ctx = blockContext(state);
    if (!ctx) return false;
    const target = dir > 0 ? followingLineBlock(state.doc, ctx) : precedingLineBlock(state.doc, ctx.blockPos);
    if (target?.node.type.name !== 'database') return false;
    if (!view.endOfTextblock(towards)) return false;

    const current = getBlockSelection(state);
    if (current.selected.size === 0) return selectNeighbour(registry, dir)(state, dispatch, view);

    if (dispatch) {
      const edge = dir > 0 ? target.pos + target.node.nodeSize : target.pos;
      const landing = dir > 0 ? lineStartBelow(state.doc, edge) : lineEndAbove(state.doc, edge, 0);
      clearBlockSelection(view);
      if (landing) {
        view.dispatch(view.state.tr.setSelection(landing).scrollIntoView());
      } else if (dir > 0) {
        const { paragraph, line } = state.schema.nodes;
        const tr = view.state.tr.insert(edge, paragraph.create(null, line.create()));
        view.dispatch(asOwnUndoStep(tr.setSelection(TextSelection.create(tr.doc, edge + 2)).scrollIntoView()));
      }
    }
    return true;
  };
}

/** The start of the nearest line at or below `pos` that holds a caret. */
function lineStartBelow(doc: PMNode, pos: number): Selection | null {
  let $pos = doc.resolve(pos);
  for (;;) {
    const found = Selection.findFrom($pos, 1, true);
    if (!found) return null;
    const ownerDepth = found.$head.depth - 1;
    if (lineIsCaretTarget(found.$head.node(ownerDepth).type)) return found;
    $pos = doc.resolve(found.$head.after(ownerDepth));
  }
}

export const LEAVE_TOP_EVENT = 'notes-leave-top';

function skippedGoingUp(block: PMNode): boolean {
  return block.type.name === 'image' || !lineIsCaretTarget(block.type);
}

function lineEndAbove(doc: PMNode, pos: number, floor: number): Selection | null {
  let $pos = doc.resolve(pos);
  for (;;) {
    const found = Selection.findFrom($pos, -1, true);
    if (!found || found.from < floor) return null;
    const ownerDepth = found.$head.depth - 1;
    if (!skippedGoingUp(found.$head.node(ownerDepth))) return found;
    $pos = doc.resolve(found.$head.before(ownerDepth));
  }
}

const removeEmptyLineBelow: Command = (state, dispatch, view) => {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.empty) return false;
  const ctx = blockContext(state);
  if (!ctx || ctx.block.type.name !== 'paragraph') return false;
  if (ctx.line.content.size > 0) return false;
  const above = precedingLineBlock(state.doc, ctx.blockPos);
  if (!above || !skippedGoingUp(above.node)) return false;

  const { block, blockPos } = ctx;
  if (dispatch) {
    const tr = state.tr.replaceWith(blockPos, blockPos + block.nodeSize, blockChildrenOf(block));
    const $at = tr.doc.resolve(blockPos);
    const lineAbove = lineEndAbove(tr.doc, blockPos, $at.start());
    if (lineAbove) {
      dispatch(asOwnUndoStep(tr.setSelection(lineAbove).scrollIntoView()));
    } else if ($at.depth === 0 && view) {
      dispatch(asOwnUndoStep(tr));
      view.dom.dispatchEvent(new CustomEvent(LEAVE_TOP_EVENT, { bubbles: true }));
    } else {
      const landing = gapCursorValid($at) ? new GapCursor($at) : Selection.near($at, -1);
      dispatch(asOwnUndoStep(tr.setSelection(landing).scrollIntoView()));
    }
  }
  return true;
};

function fillGap(state: EditorState, at: number, text: string): Transaction {
  const { paragraph, line } = state.schema.nodes;
  const content = text.length > 0 ? state.schema.text(text) : null;
  const tr = state.tr.insert(at, paragraph.create(null, line.create(null, content)));
  // The content starts two positions past the block's opening.
  tr.setSelection(TextSelection.create(tr.doc, at + 2 + text.length));
  return tr;
}

type Axis = 'horiz' | 'vert';

function gapArrow(axis: Axis, dir: 1 | -1): Command {
  const towards = axis === 'vert' ? (dir > 0 ? 'down' : 'up') : dir > 0 ? 'right' : 'left';
  return (state, dispatch, view) => {
    const sel = state.selection;

    if (sel instanceof GapCursor) {
      const $next = findGapFrom(sel.$head, dir, true);
      const found = $next ? new GapCursor($next) : Selection.findFrom(sel.$head, dir, true);
      if (found && dispatch) dispatch(state.tr.setSelection(found).scrollIntoView());
      return true;
    }

    if (!view || !(sel instanceof TextSelection) || !sel.empty || sel.$head.depth === 0) return false;
    const $gap = findGapFrom(gapSearchStart(sel.$head, dir), dir, false);
    if (!$gap || !view.endOfTextblock(towards)) return false;
    if (dispatch) dispatch(state.tr.setSelection(new GapCursor($gap)).scrollIntoView());
    return true;
  };
}

const enterAtGap: Command = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof GapCursor)) return false;
  if (dispatch) dispatch(asOwnUndoStep(fillGap(state, sel.head, '').scrollIntoView()));
  return true;
};

function drawGapCaret(): HTMLElement {
  const caret = document.createElement('div');
  caret.className = 'notes-gap-caret';
  caret.setAttribute('contenteditable', 'false');
  return caret;
}

export function gapCursorPlugin(registry: BlockRegistry): Plugin {
  const gapKeys = keydownHandler({
    ArrowLeft: gapArrow('horiz', -1),
    ArrowRight: gapArrow('horiz', 1),
    ArrowUp: chainCommands(arrowAcrossDatabase(registry, -1), gapArrow('vert', -1)),
    ArrowDown: chainCommands(arrowAcrossDatabase(registry, 1), gapArrow('vert', 1)),
    Enter: enterAtGap,
    Backspace: chainCommands(removeEmptyLineBelow, selectNeighbour(registry, -1)),
    Delete: selectNeighbour(registry, 1),
  });

  return new Plugin({
    props: {
      decorations(state) {
        const sel = state.selection;
        if (!(sel instanceof GapCursor)) return null;
        return DecorationSet.create(state.doc, [
          Decoration.widget(sel.head, drawGapCaret, { key: 'notes-gap-caret' }),
        ]);
      },
      handleKeyDown: gapKeys,
      handleTextInput(view: EditorView, from: number, to: number, text: string) {
        const sel = view.state.selection;
        if (!(sel instanceof GapCursor)) return false;
        if (from !== sel.head || to !== sel.head) return false;
        view.dispatch(fillGap(view.state, sel.head, text).scrollIntoView());
        return true;
      },
      handleClick(view: EditorView, pos: number) {
        if (!view.editable) return false;
        const $pos = view.state.doc.resolve(pos);
        if (!gapCursorValid($pos)) return false;
        view.dispatch(view.state.tr.setSelection(new GapCursor($pos)));
        return true;
      },
      createSelectionBetween(_view, $anchor, $head) {
        return $anchor.pos === $head.pos && gapCursorValid($head) ? new GapCursor($head) : null;
      },
      handleDOMEvents: {
        beforeinput(view, event) {
          const sel = view.state.selection;
          if (!(sel instanceof GapCursor)) return false;
          const input = event as InputEvent;
          // Typed text is answered before the DOM changes since the parser would fold it into the next block.
          if (input.inputType === 'insertText' && typeof input.data === 'string') {
            event.preventDefault();
            view.dispatch(fillGap(view.state, sel.head, input.data).scrollIntoView());
            return true;
          }
          if (input.inputType !== 'insertCompositionText') return false;
          view.dispatch(fillGap(view.state, sel.head, ''));
          return false;
        },
      },
    },
  });
}
