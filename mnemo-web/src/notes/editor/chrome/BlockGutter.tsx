import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RefObject } from 'react';
import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';

import { AppIcon } from '@/components/icon/AppIcon';
import type { DragPress } from '@/lib/dnd/usePointerDrag';
import { cn } from '@/lib/utils';
import {
  Menu,
  MenuCheckItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSubMenu,
  MenuTrigger,
} from '@/components/ui/menu';
import { useT } from '@/i18n/useT';

import { deepestBlockAt } from '../pipeline/block-locate';
import { blockChildrenOf } from '../blocks/shared';
import type { BlockRegistry } from '../registry/build';
import { clearBlockSelection, getBlockSelection, setBlockSelection } from '../../selection/block-selection-plugin';
import { markedRun, registerBlockKeyAnnouncer } from '../commands/block-keys';
import { applyGrip, gripIntent } from '../../selection/grip-selection';
import { sidsWithin } from '../../selection/block-selection';
import { useBlockDrag, type BlockDragHandle } from './useBlockDrag';
import { insertBlockBelow, locateBlock, type BlockLocation } from './block-commands';
import { openInsertMenu } from '../slash';
import type { Rect } from '../floating/position';
import { registerBlockDragPress } from './block-drag-bridge';
import { setDragMarks } from './drag-marks';
import { holdGrabbingCursor } from './drag-cursor';
import {
  blockIcon,
  blockLabel,
  blockMenuItems,
  blockPreview,
  runBlockAction,
  runBlockRequest,
  runBlockVerb,
  type BlockMenuAction,
  type BlockMenuChoice,
  type BlockMenuRequest,
  type BlockMenuVerb,
} from './block-menu-items';
import { calloutIconRequest } from './callout-icon-request';
import {
  chromeMinLeft,
  chromeRowGeometry,
  chromeRowTop,
  rowTopForLine,
  splitterBarY,
  type ChromeRow,
  type FirstLine,
} from './chrome-row';
import { firstLineBox, rowReserve } from './first-line';
import { Announcer } from './Announcer';
import { useAnnouncer } from './useAnnouncer';
import { useBlockKeyHints } from './useBlockKeyHints';

/**
 * The gutter chrome for one note's blocks: a drag handle and an add-below button
 * that follow the hovered (or caret) block, plus the block action menu the handle
 * opens.
 *
 * It is one floating layer, not a widget per block. Two reasons: the top-level
 * blocks carry `content-visibility` paint containment, so anything drawn in a
 * left gutter that lived inside a block would be clipped at the block's edge;
 * and a single repositioned handle is O(1) where per-block widgets would be
 * O(blocks) against the tens-of-thousands target.
 *
 * The row is positioned rather than portalled, so it stays a child of the note's
 * pane. Only the drag ghost and the drop line go to the body, which is what lets
 * them draw over the sidebar. The marquee reads the row as page rather than
 * chrome (see `data-block-gutter` below), so the strip beside a hovered block is
 * still somewhere a block selection can start.
 *
 * The unit the handle points at is the *deepest* hovered block, not the
 * top-level one: inside a two-column row every cell child gets the handle
 * beside itself, which is what the desktop does (each EditableBlock in a column
 * carries its own grip) and what Notion does. Hovering the row's own scenery -
 * its padding, the splitter lane - offers the row itself. The menu's verbs and
 * the grip's selection act on that same unit; a drag on a nested block extracts
 * it to a top-level gap (see {@link useBlockDrag}).
 *
 * Hover is a *row*, not an element. The pointer anywhere in the band that spans
 * the document plus the margin the chrome is drawn in claims the block at that
 * height, so reaching for the buttons never means threading the pointer back
 * through the text first, and the vertical gaps between blocks hold the last
 * block rather than blanking the chrome. That is what the layer being floating
 * costs us: a per-block widget would get all of this from `:hover` on its own
 * box, but paint containment forbids one.
 *
 * The drag itself is {@link useBlockDrag}; this owns only the chrome and the menu.
 */

/** Where in the text column a lane hover probes for the block on that row. */
const PROBE_INSET = 8;

/** A row's cell, and the divider drawn between two of them. */
const COLUMN_GROUP = '[data-two-column]';
const COLUMN_SPLITTER = '.notes-column-splitter';
/** The custom property that holds the bar's centre, from the splitter's top, while the row is over it. */
const SPLITTER_BAR_Y = '--notes-splitter-bar-y';
const SPLITTER_BAR_HEIGHT = '--notes-splitter-bar-h';

/** Puts a splitter's bar back at the middle, once a drag that holds it where it is has ended. */
function releaseBar(splitter: HTMLElement, afterDrag: boolean): void {
  const clear = () => {
    splitter.style.removeProperty(SPLITTER_BAR_Y);
    splitter.style.removeProperty(SPLITTER_BAR_HEIGHT);
  };
  if (!afterDrag) {
    clear();
    return;
  }
  const done = () => {
    window.removeEventListener('pointerup', done);
    window.removeEventListener('pointercancel', done);
    clear();
  };
  window.addEventListener('pointerup', done);
  window.addEventListener('pointercancel', done);
}

/** How far past the row's own box the corridor that protects it reaches. */
const CORRIDOR_MARGIN = 4;

/**
 * Every button in the chrome row reads the same; only the grip adds a cursor. Quiet at rest, a
 * wash behind only the one under the pointer, and a deeper one while its menu is open.
 */
const CHROME_BUTTON =
  'grid h-6 w-[22px] place-items-center rounded-[5px] text-ink-4 transition-colors hover:bg-frame-hover hover:text-ink-2 aria-expanded:bg-frame-active aria-expanded:text-ink-2 active:bg-frame-active';

interface ActiveBlock {
  /** Position just before the block node, any depth. */
  pos: number;
  node: PMNode;
  /** 1 for a top-level block; deeper for a cell child. */
  depth: number;
  /** The top-level ancestor's document-child index, for the reorder. */
  topIndex: number;
  /** The block's own DOM element, kept so a scroll re-reads one rect rather than a search. */
  dom: HTMLElement;
  rect: DOMRect;
  /** The document's own left edge, for deciding whether the chrome has margin to sit in. */
  rootLeft: number;
  /** The block's first line as drawn, which is what the row is centred on. */
  line: FirstLine;
  /**
   * Whether block children live inside this block's DOM. False for a leaf,
   * which lets hover skip re-resolving while the pointer crosses the leaf's
   * own inline elements; a block that can retarget to a nested child cannot.
   */
  hasNestedBlocks: boolean;
  /** The document the position was read from; a pos is only valid against its own doc. */
  doc: PMNode;
}

/** The direct child element of the editor root that an event target sits inside. O(depth), no search. */
function topLevelElement(root: HTMLElement, target: EventTarget | null): HTMLElement | null {
  let el: Node | null = target instanceof Node ? target : null;
  while (el && el.parentNode !== root) el = el.parentNode;
  return el instanceof HTMLElement && el.parentNode === root ? el : null;
}

/**
 * The document position of an element, through ProseMirror's own DOM->pos map.
 *
 * `posAtDOM` throws (or answers -1) for DOM a NodeView draws outside its
 * contentDOM - the column splitter, a checklist's box - so those fall back to
 * the top-level child the element sits inside, which always maps.
 */
function posOfElement(view: EditorView, el: Element): number | null {
  try {
    const pos = view.posAtDOM(el, 0);
    if (pos >= 0) return pos;
  } catch {
    // fall through to the top-level fallback
  }
  const top = topLevelElement(view.dom, el);
  if (!top || top === el) return null;
  try {
    const pos = view.posAtDOM(top, 0);
    return pos >= 0 ? pos : null;
  } catch {
    return null;
  }
}

/** The first line is measured when the row is placed, not on every hover and caret move. */
const UNMEASURED_LINE: FirstLine = { top: 0, height: 0 };

/** The active-block record for the deepest block containing a document position. */
function blockFromPos(view: EditorView, registry: BlockRegistry, pos: number): ActiveBlock | null {
  const located = deepestBlockAt(view.state.doc, registry, pos);
  if (!located) return null;
  const dom = view.nodeDOM(located.pos);
  if (!(dom instanceof HTMLElement)) return null;
  const rootLeft = view.dom.getBoundingClientRect().left;
  return {
    pos: located.pos,
    node: located.node,
    depth: located.depth,
    topIndex: located.topIndex,
    dom,
    rect: dom.getBoundingClientRect(),
    rootLeft,
    line: UNMEASURED_LINE,
    hasNestedBlocks: blockChildrenOf(located.node).length > 0,
    doc: view.state.doc,
  };
}

/**
 * The block a record names, against the live document. A position is only
 * meaningful against the document it was read from, and a block with no view of
 * its own has its element rebuilt outright when an attr changes, so once the
 * document has moved on the block is re-found by the one thing that survives, its
 * sid. Null when it is gone.
 */
function liveBlock(view: EditorView, registry: BlockRegistry, block: ActiveBlock): ActiveBlock | null {
  if (block.doc === view.state.doc) return block;
  const found = locateBlock(view.state, registry, block.pos, String(block.node.attrs.sid ?? ''));
  return found ? blockFromPos(view, registry, found.pos) : null;
}

/**
 * The drag's record of a block: its top-level index when it has one, its position, identity and name.
 *
 * Pressed on a block inside a marked run of top-level siblings, the whole run is what is picked up.
 */
function handleFor(
  view: EditorView,
  registry: BlockRegistry,
  block: Pick<ActiveBlock, 'pos' | 'node' | 'depth' | 'topIndex'>,
  t: ReturnType<typeof useT>,
): BlockDragHandle {
  const handle: BlockDragHandle = {
    index: block.depth === 1 ? block.topIndex : null,
    pos: block.pos,
    sid: String(block.node.attrs.sid ?? ''),
    label: blockLabel(block.node, t),
    preview: blockPreview(block.node, t),
    icon: blockIcon(block.node),
    count: 1,
  };
  const selected = getBlockSelection(view.state).selected;
  if (block.depth !== 1 || selected.size < 2) return handle;
  const run = markedRun(view.state, registry, selected);
  if (!run || run.first.parentPos >= 0) return handle;
  if (block.pos < run.first.pos || block.pos >= run.last.pos + run.last.node.nodeSize) return handle;
  const first = view.state.doc.resolve(run.first.pos).index(0);
  const last = view.state.doc.resolve(run.last.pos).index(0);
  if (last === first) return handle;
  return {
    ...handle,
    index: first,
    pos: run.first.pos,
    preview: blockPreview(run.first.node, t),
    icon: blockIcon(run.first.node),
    count: last - first + 1,
  };
}

/** Where the row beside a block is drawn, from the measurements the record already holds. */
function rowOf(active: ActiveBlock): ChromeRow {
  return chromeRowGeometry({
    blockLeft: active.rect.left,
    rootLeft: active.rootLeft,
    reserve: rowReserve(active.dom),
  });
}

/**
 * The strip a pointer crosses on its way from a block to its own row.
 *
 * Only ever claimed when the row is drawn over content: those pixels belong to
 * another block, and resolving them moves the row away from the pointer that is
 * reaching for it. A row in the page margin has nothing under it to resolve to,
 * and the lane probe there answers by height on purpose, so the corridor stays
 * out of that case entirely. It reaches no further than the row, the gap it
 * keeps off the block, and a few pixels above and below, so a pointer that
 * leaves resolves normally on its next move.
 */
function inChromeCorridor(active: ActiveBlock, x: number, y: number): boolean {
  const row = rowOf(active);
  if (!row.overContent) return false;
  if (x < row.left - CORRIDOR_MARGIN || x > active.rect.left) return false;
  const top = rowTopForLine(active.line, row.height);
  return y >= top - CORRIDOR_MARGIN && y <= top + row.height + CORRIDOR_MARGIN;
}

/** The active-block record for the deepest block whose DOM contains `el`. */
function blockFromElement(view: EditorView, registry: BlockRegistry, el: Element): ActiveBlock | null {
  const pos = posOfElement(view, el);
  if (pos === null) return null;
  return blockFromPos(view, registry, pos);
}

export function BlockGutter({
  view,
  registry,
  scrollRef,
}: {
  view: EditorView;
  registry: BlockRegistry;
  /** The note's scroller, which is as far as the row may travel. */
  scrollRef: RefObject<HTMLElement | null>;
}) {
  const t = useT();
  const hintFor = useBlockKeyHints();
  const drag = useBlockDrag(view);
  const dragging = drag.handle !== null;

  const [active, setActive] = useState<ActiveBlock | null>(null);
  const [clip, setClip] = useState<{ top: number; bottom: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const { message: announcement, announce } = useAnnouncer();
  useEffect(
    () =>
      registerBlockKeyAnnouncer(view, (notice) =>
        announce(
          t(
            'NotesEditor',
            notice === 'movedUp' ? 'BlockMovedUp' : notice === 'movedDown' ? 'BlockMovedDown' : 'BlockDuplicated',
          ),
        ),
      ),
    [view, announce, t],
  );

  // The menu is open on the block, so the chrome stays on it: the menu is
  // portalled outside the hover band and takes focus out of the editor, which
  // hover and caret would otherwise read as the block having been left.
  const pinned = menuOpen;

  const gripRef = useRef<HTMLButtonElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  /**
   * Whether a row in the open menu has run something.
   *
   * Closing a menu hands focus back to the control that opened it, which is
   * what a keyboard user wants after Escape or a press outside. It is wrong
   * after a verb: the verb has already put the caret back in the document, and
   * the restore takes it straight out again onto a grip that is not in the tab
   * order and that reopens the menu on Space. Cleared on every open, so one
   * verb never covers the close after it.
   */
  const itemRanRef = useRef(false);
  // The blocks hover and the caret point at, and the element hover last resolved,
  // so a pointer moving within one element does no work.
  const activeRef = useRef<ActiveBlock | null>(null);
  const hoveredRef = useRef<ActiveBlock | null>(null);
  const hoveredElRef = useRef<Element | null>(null);
  const caretRef = useRef<ActiveBlock | null>(null);
  const overChromeRef = useRef(false);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** A column splitter is being dragged. The gutter stays hidden as the lanes reflow under it. */
  const onSplitterRef = useRef(false);
  // A row that unmounts under the pointer (a grip drag starting) never gets its
  // pointer leave, so its going is what clears the flag.
  const setOverlay = useCallback((el: HTMLDivElement | null) => {
    overlayRef.current = el;
    if (!el) overChromeRef.current = false;
  }, []);

  const refresh = useCallback(() => {
    if (dragging) return;
    if (onSplitterRef.current) {
      activeRef.current = null;
      setActive(null);
      return;
    }
    // While a layer of ours is open the handle stays on its block; otherwise hover
    // wins over the caret. Re-read the chosen block's rect so a scroll keeps the
    // handle pinned to it, but keep pos/node without another lookup unless the
    // document changed under the snapshot (a menu command, a drop, an attr
    // write, an invariant repair).
    let chosen = pinned ? activeRef.current : (hoveredRef.current ?? caretRef.current);
    if (chosen && chosen.doc !== view.state.doc) {
      chosen = liveBlock(view, registry, chosen);
      if (pinned) activeRef.current = chosen;
      else if (hoveredRef.current) hoveredRef.current = chosen;
      else caretRef.current = chosen;
    }
    if (!chosen || !chosen.dom.isConnected) {
      activeRef.current = null;
      setActive(null);
      return;
    }
    const rootLeft = view.dom.getBoundingClientRect().left;
    const next: ActiveBlock = {
      ...chosen,
      rect: chosen.dom.getBoundingClientRect(),
      rootLeft,
      line: firstLineBox(chosen.dom),
    };
    activeRef.current = next;
    setActive(next);
    const bounds = scrollRef.current?.getBoundingClientRect();
    setClip(bounds ? { top: bounds.top, bottom: bounds.bottom } : null);
  }, [dragging, pinned, view, registry, scrollRef]);

  // Track the hovered block, the caret block, and hover over the chrome itself.
  useEffect(() => {
    if (dragging) return;
    const root = view.dom;

    const scheduleClear = () => {
      if (clearTimer.current) clearTimeout(clearTimer.current);
      clearTimer.current = setTimeout(() => {
        if (!overChromeRef.current && hoveredRef.current === null && !pinned) {
          if (!view.hasFocus()) caretRef.current = null;
          refresh();
        }
      }, 140);
    };

    const onPointerMove = (event: PointerEvent) => {
      const splitter = root.querySelector(`${COLUMN_SPLITTER}.is-dragging`) !== null;
      if (splitter !== onSplitterRef.current) {
        onSplitterRef.current = splitter;
        hoveredElRef.current = null;
        hoveredRef.current = null;
        refresh();
      }
      if (splitter) return;
      // The chrome is drawn over the lane (and, beside a nested block, over the
      // neighbouring cell): a pointer on it stays on the block it belongs to
      // rather than retargeting to whatever it happens to cover.
      if (event.target instanceof Node && overlayRef.current?.contains(event.target)) return;
      // And the pixels between a block and a row drawn over the neighbouring
      // cell are that neighbour's, so crossing them has to keep the block whose
      // row is being reached for rather than answer with what is underneath.
      const current = activeRef.current;
      if (current && inChromeCorridor(current, event.clientX, event.clientY)) return;
      const bounds = root.getBoundingClientRect();
      const inBand =
        event.clientY >= bounds.top &&
        event.clientY <= bounds.bottom &&
        event.clientX >= chromeMinLeft(bounds.left) &&
        event.clientX <= bounds.right;
      if (!inBand) {
        hoveredElRef.current = null;
        hoveredRef.current = null;
        scheduleClear();
        return;
      }
      // In the margin the row is what is hovered, so the block is read off the
      // start of the text column at the pointer's height.
      const el =
        event.clientX >= bounds.left
          ? event.target instanceof Element
            ? event.target
            : null
          : document.elementFromPoint(bounds.left + PROBE_INSET, event.clientY);
      // The gaps between blocks, and any floating chrome the probe lands on,
      // resolve to nothing; the row keeps whichever block it had. So does the
      // splitter between two cells: it is drawn by the view rather than by the
      // document, so it maps to no position of its own and resolving it falls
      // back to the row that contains it, whose first block is in the *other*
      // cell. Held here, before the cache, so it neither resolves nor becomes
      // the element a later move is compared against.
      if (!el || el === root || !root.contains(el) || el.closest(COLUMN_SPLITTER)) return;
      // A move within the same element is the common case and does nothing.
      if (el === hoveredElRef.current) return;
      hoveredElRef.current = el;
      // Crossing between a leaf block's own inline elements (a bold span, a
      // link) cannot change the target, so it skips the DOM->pos resolution -
      // which walks preceding siblings and is O(document) for a late block.
      // A block holding nested blocks has to re-resolve: the pointer may have
      // moved onto a child that is its own target.
      const hovered = hoveredRef.current;
      if (
        hovered &&
        !hovered.hasNestedBlocks &&
        hovered.doc === view.state.doc &&
        hovered.dom.isConnected &&
        hovered.dom.contains(el)
      ) {
        return;
      }
      hoveredRef.current = blockFromElement(view, registry, el);
      // Landing on the same block again (parent line to child and back) needs no
      // state churn; the rect is refreshed by the scroll listener when it moves.
      if (hovered && hoveredRef.current && hovered.pos === hoveredRef.current.pos && hovered.doc === hoveredRef.current.doc) {
        return;
      }
      refresh();
    };
    const onCaret = () => {
      caretRef.current = blockFromPos(view, registry, view.state.selection.head);
      if (hoveredRef.current === null) refresh();
    };

    // On the document, not the editor: the band reaches past the editor's own
    // box, and a pointer that leaves it has to be seen leaving.
    document.addEventListener('pointermove', onPointerMove);
    root.addEventListener('keyup', onCaret);
    root.addEventListener('mouseup', onCaret);
    root.addEventListener('focus', onCaret, true);
    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('keyup', onCaret);
      root.removeEventListener('mouseup', onCaret);
      root.removeEventListener('focus', onCaret, true);
      // A hover-clear armed just before a note switch would otherwise fire after
      // this component is gone and set state on the unmounted tree.
      if (clearTimer.current) clearTimeout(clearTimer.current);
    };
  }, [view, registry, dragging, pinned, refresh]);

  // Pin the ghost to the cursor the frame it appears, so it never paints at 0,0.
  useLayoutEffect(() => {
    if (dragging) drag.placeGhost();
  });

  // The source stays on the page at 40% while it is carried, and a lane about to receive the
  // block washes in accent. Both are decorations, taken off when the drag ends.
  const dragged = drag.handle;
  const laneAt = dragging && drag.target?.kind === 'cell' ? drag.target.cellPos : null;
  useLayoutEffect(() => {
    if (!dragged) return;
    const first = dragged.pos;
    const doc = view.state.doc;
    const source: { from: number; to: number }[] = [];
    if (dragged.index === null) {
      const node = doc.nodeAt(first);
      if (node) source.push({ from: first, to: first + node.nodeSize });
    } else {
      let at = first;
      for (let i = dragged.index; i < dragged.index + dragged.count && i < doc.childCount; i++) {
        source.push({ from: at, to: at + doc.child(i).nodeSize });
        at += doc.child(i).nodeSize;
      }
    }
    setDragMarks(view, { source, lane: laneAt });
  }, [dragged, laneAt, view]);
  useLayoutEffect(() => {
    if (!dragging) return;
    return holdGrabbingCursor();
  }, [dragging]);
  // Picking up a block outside the marked ones leaves nothing marked behind.
  useLayoutEffect(() => {
    if (!dragged) return;
    const selected = getBlockSelection(view.state).selected;
    if (selected.size === 0) return;
    const node = view.state.doc.nodeAt(dragged.pos);
    const leaves = node ? sidsWithin(view.state.doc, registry, dragged.pos, node) : [];
    if (!leaves.some((sid) => selected.has(sid))) clearBlockSelection(view);
  }, [dragged, view, registry]);
  useLayoutEffect(() => {
    if (!dragged) return;
    return () => setDragMarks(view, null);
  }, [dragged, view]);

  // A drop moves the document under the row. Once the drag is over the block is
  // re-found, so the row and the next press follow it to where it landed rather
  // than staying at the slot it left.
  useEffect(() => {
    if (!dragging) refresh();
  }, [dragging, refresh]);

  // A scroll or resize moves the block under a shown handle; re-measure it.
  useEffect(() => {
    const onGeometry = () => refresh();
    window.addEventListener('scroll', onGeometry, true);
    window.addEventListener('resize', onGeometry);
    return () => {
      window.removeEventListener('scroll', onGeometry, true);
      window.removeEventListener('resize', onGeometry);
    };
  }, [refresh]);

  const runCommand = useCallback(
    (build: (state: EditorState, loc: BlockLocation) => Transaction | null, message: string) => {
      const current = activeRef.current;
      if (!current) return;
      const loc = locateBlock(view.state, registry, current.pos, String(current.node.attrs.sid ?? ''));
      if (!loc) return;
      const tr = build(view.state, loc);
      if (!tr) return;
      view.dispatch(tr);
      view.focus();
      // The snapshot's positions died with the old document; re-derive so the
      // next click or drag on the still-shown handle acts on the right block.
      refresh();
      announce(message);
    },
    [view, registry, announce, refresh],
  );

  const openBlockList = useCallback(
    (anchor: Rect) => {
      const current = activeRef.current;
      if (!current) return;
      const loc = locateBlock(view.state, registry, current.pos, String(current.node.attrs.sid ?? ''));
      if (loc && openInsertMenu(view, anchor, loc.pos)) return;
      runCommand((state, at) => insertBlockBelow(state, at), t('NotesEditor', 'BlockInserted'));
    },
    [view, registry, runCommand, t],
  );

  const runVerb = useCallback(
    (verb: BlockMenuVerb) => {
      const current = activeRef.current;
      if (!current) return;
      const target = { pos: current.pos, sid: String(current.node.attrs.sid ?? '') };
      // Set before the verb runs, and taken back only if it declines. The verb
      // ends by putting the caret in the document, and that focus change is
      // itself what dismisses the menu, so the close handler reads this while
      // the call below is still on the stack.
      itemRanRef.current = true;
      if (!runBlockVerb(view, registry, target, verb)) {
        itemRanRef.current = false;
        return;
      }
      refresh();
      if (verb.announce !== null) announce(verb.announce);
    },
    [view, registry, announce, refresh],
  );

  const runAction = useCallback(
    (action: BlockMenuAction) => {
      const current = activeRef.current;
      if (!current) return;
      const target = { pos: current.pos, sid: String(current.node.attrs.sid ?? '') };
      // Same order and the same reason as a verb: an action that raises its own
      // surface has taken the focus before this call returns.
      itemRanRef.current = true;
      if (!runBlockAction(view, registry, target, action)) itemRanRef.current = false;
    },
    [view, registry],
  );

  const raise = useCallback((entry: BlockMenuRequest) => {
    const current = activeRef.current;
    if (!current) return;
    runBlockRequest({ pos: current.pos, sid: String(current.node.attrs.sid ?? '') }, entry);
  }, []);

  /**
   * What a block's own body reaches to start this drag.
   *
   * Stable across renders, reading everything it needs from a ref, so the registration is made
   * once per view rather than replaced on every hover. It resolves the handle here because the
   * registry and the translator that names a block live here; a NodeView knows only its position.
   */
  const latest = useRef({ view, registry, t, press: drag.press });
  useEffect(() => {
    latest.current = { view, registry, t, press: drag.press };
  });

  const pressFromBlock = useCallback((event: DragPress, pos: number) => {
    const { view: liveView, registry: liveRegistry, t: translate, press } = latest.current;
    const located = deepestBlockAt(liveView.state.doc, liveRegistry, pos);
    if (located) press(event, handleFor(liveView, liveRegistry, located, translate));
  }, []);

  useEffect(() => registerBlockDragPress(view, pressFromBlock), [view, pressFromBlock]);

  const handleBlock = active;
  const handle = handleBlock
    ? { label: blockLabel(handleBlock.node, t), sid: String(handleBlock.node.attrs.sid ?? '') }
    : null;

  // Sibling context for the menu's disabled states; commands re-locate fresh.
  const menuLocation =
    handleBlock && menuOpen
      ? locateBlock(view.state, registry, handleBlock.pos, String(handleBlock.node.attrs.sid ?? ''))
      : null;

  const menuEntries =
    handleBlock && menuOpen
      ? blockMenuItems({ state: view.state, registry, node: handleBlock.node, location: menuLocation, t })
      : [];

  const renderVerb = (verb: BlockMenuVerb) => (
    <MenuItem
      key={verb.id}
      icon={verb.icon}
      danger={verb.danger}
      emphasis={verb.emphasis}
      disabled={verb.disabled}
      hint={verb.disabled ? undefined : hintFor(verb.id, getBlockSelection(view.state).selected.size > 0)}
      onSelect={() => runVerb(verb)}
    >
      {verb.label}
    </MenuItem>
  );

  const renderAction = (action: BlockMenuAction) =>
    action.checked === undefined ? (
      <MenuItem
        key={action.id}
        icon={action.icon}
        danger={action.danger}
        disabled={action.disabled}
        onSelect={() => runAction(action)}
      >
        {action.label}
      </MenuItem>
    ) : (
      <MenuCheckItem
        key={action.id}
        checked={action.checked}
        icon={action.icon}
        disabled={action.disabled}
        onSelect={() => runAction(action)}
      >
        {action.label}
      </MenuCheckItem>
    );

  const renderChoice = (choice: BlockMenuChoice) =>
    choice.kind === 'verb' ? renderVerb(choice) : renderAction(choice);

  // The same two buttons side by side beside every block, centred on its first line, whatever
  // the block is. A block with its own affordance carries it in the document rather than in
  // this row.
  const row = handleBlock ? rowOf(handleBlock) : null;
  const rowTop =
    handleBlock && row
      ? clip
        ? chromeRowTop({
            blockTop: handleBlock.rect.top,
            blockBottom: handleBlock.rect.bottom,
            rowTop: rowTopForLine(handleBlock.line, row.height),
            rowHeight: row.height,
            clipTop: clip.top,
            clipBottom: clip.bottom,
          })
        : rowTopForLine(handleBlock.line, row.height)
      : null;

  // The row can sit over a splitter's lane. The bar moves up or down clear of it, never sideways.
  const rowBlockDom = row && rowTop !== null && !dragging ? handleBlock?.dom : undefined;
  const rowLeft = row?.left ?? 0;
  const rowWidth = row?.width ?? 0;
  const rowHeight = row?.height ?? 0;
  const movedBars = useRef(new Map<HTMLElement, { key: string; y: number; height: number | null }>());
  useLayoutEffect(() => {
    // Everything is read before anything is written, and a bar already where it should be is left alone.
    const next = new Map<HTMLElement, { key: string; y: number; height: number | null }>();
    if (rowBlockDom && rowTop !== null) {
      let group = rowBlockDom.parentElement?.closest(COLUMN_GROUP) ?? null;
      while (group) {
        const splitter = group.querySelector(`:scope > ${COLUMN_SPLITTER}`);
        if (splitter instanceof HTMLElement) {
          const box = splitter.getBoundingClientRect();
          if (rowLeft < box.right && rowLeft + rowWidth > box.left) {
            const y = splitterBarY({
              splitterTop: box.top,
              splitterHeight: box.height,
              rowTop,
              rowBottom: rowTop + rowHeight,
            });
            if (y !== null) next.set(splitter, { key: `${String(y.y)}/${String(y.height)}`, ...y });
          }
        }
        group = group.parentElement?.closest(COLUMN_GROUP) ?? null;
      }
    }
    const moved = movedBars.current;
    // A bar being dragged stays where it was pressed, and goes back when the drag ends.
    for (const splitter of moved.keys()) if (!next.has(splitter)) releaseBar(splitter, splitter.classList.contains('is-dragging'));
    for (const [splitter, bar] of next) {
      if (moved.get(splitter)?.key === bar.key) continue;
      splitter.style.setProperty(SPLITTER_BAR_Y, `${String(bar.y)}px`);
      if (bar.height === null) splitter.style.removeProperty(SPLITTER_BAR_HEIGHT);
      else splitter.style.setProperty(SPLITTER_BAR_HEIGHT, `${String(bar.height)}px`);
    }
    movedBars.current = next;
  }, [rowBlockDom, rowTop, rowLeft, rowWidth, rowHeight]);
  useEffect(() => {
    const moved = movedBars;
    return () => {
      for (const splitter of moved.current.keys()) releaseBar(splitter, false);
      moved.current = new Map();
    };
  }, []);

  /**
   * Fades in, and then moves without animating.
   *
   * Two deliberate halves. The row arriving is a new thing on screen, and a thing
   * that appears instantly reads as a flicker, so it fades. The row moving from one
   * block to the next is the *same* control pointing somewhere else, and animating
   * that would put a widget gliding down the page after the pointer for the whole
   * length of a document, which is the kind of motion that makes an editor feel
   * busy rather than smooth. Repositioning instantly reads as "it was already
   * there", which is what a quiet gutter should read as.
   *
   * The animation runs on mount only, and moving between blocks does not remount,
   * so the two halves need no coordination.
   */
  const overlay = handleBlock && handle && row && rowTop !== null && !dragging ? (
    <div
      ref={setOverlay}
      // The row floats over the page margin, and the marquee starts there. The
      // two buttons answer their own presses; this marks the space around them
      // as still belonging to the page, so hovering a block never turns the
      // strip beside it into somewhere a marquee cannot begin.
      data-block-gutter
      className="animate-fade-in fixed z-40 flex items-center gap-0.5 rounded"
      style={{ left: row.left, top: rowTop, width: row.width, height: row.height }}
      onPointerEnter={() => {
        overChromeRef.current = true;
      }}
      onPointerLeave={() => {
        overChromeRef.current = false;
      }}
    >
      {/*
       * Neither button is a tab stop. This row follows the caret as much as
       * the pointer, so it is already mounted, at the caret's own block, the
       * moment a reader is simply typing; a stray Tab with nowhere else
       * assigned to it in the editor would otherwise land here first, an
       * invisible detour into editing chrome the reader never asked to reach
       * and cannot tell they are in, before the editor's own selection lets
       * go of anything. The same reason the checklist box and callout glyph
       * opt out: the pointer already reaches these two, and the grip still
       * takes real keyboard focus back on its own terms when its menu closes.
       */}
      <button
        type="button"
        tabIndex={-1}
        aria-label={t('NotesEditor', 'InsertBlockBelow')}
        className={CHROME_BUTTON}
        onClick={(event) => openBlockList(event.currentTarget.getBoundingClientRect())}
      >
        <AppIcon name="common/plus" size={15} />
      </button>
      <button
        ref={gripRef}
        type="button"
        tabIndex={-1}
        aria-label={t('NotesEditor', 'BlockActionsFormat', { 0: handle.label })}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className={cn(CHROME_BUTTON, 'cursor-grab active:cursor-grabbing')}
        onPointerDown={(event) => {
          // The row's record can predate an edit made while the pointer stayed on
          // the block, and the drag holds it to its position, so it is re-found.
          const fresh = liveBlock(view, registry, handleBlock);
          if (fresh) drag.press(event, handleFor(view, registry, fresh, t));
        }}
        onClick={(event) => {
          // Swallow the click that tails a drag; a real click acts.
          if (drag.suppressClick(handle.sid)) {
            event.preventDefault();
            return;
          }
          // The desktop's grip modifier map: plain selects the block, Ctrl/Cmd
          // toggles it, Shift ranges from the anchor, Ctrl+Shift adds the range.
          // The plain click also opens the block menu the port's grip owns -
          // select-and-menu together are Notion's reading of the same gesture.
          // The snapshot's pos is re-verified against the live document first: a
          // stale position turned into a [pos, pos+size) range would select - and
          // a following Delete would remove - whatever block sits there now.
          const intent = gripIntent(event);
          const loc = locateBlock(view.state, registry, handleBlock.pos, handle.sid);
          if (!loc) return;
          const current = getBlockSelection(view.state);
          const next = applyGrip(view.state.doc, registry, current, loc.pos, loc.node, intent);
          // The selection announcer speaks the new count; the grip stays quiet
          // so the two live regions never double up.
          if (next !== current) setBlockSelection(view, next);
          if (intent === 'select') {
            // The grip is where the menu really opens, so it is where the last
            // open's answer is forgotten; radix is only told when to close.
            itemRanRef.current = false;
            setMenuOpen((open) => !open);
            return;
          }
          view.focus();
        }}
      >
        <AppIcon name="common/grip-vertical" size={15} />
      </button>
      <Menu
        open={menuOpen}
        onOpenChange={(open) => {
          setMenuOpen(open);
          if (open) {
            itemRanRef.current = false;
            return;
          }
          refresh();
          // A row that ran has already decided where the caret goes, and a row
          // that raised a layer has handed it the focus; taking it back here
          // would undo the first and dismiss the second in the frame it opens.
          if (itemRanRef.current || calloutIconRequest() !== null) return;
          requestAnimationFrame(() => gripRef.current?.focus());
        }}
      >
        {/* An inert anchor the menu positions against, so the grip owns its own
            pointer gesture (drag vs click) instead of radix opening on press. */}
        <MenuTrigger asChild>
          <span aria-hidden className="pointer-events-none absolute bottom-0 right-0 h-0 w-0" />
        </MenuTrigger>
        <MenuContent align="start" opensDialog={() => itemRanRef.current}>
          {menuEntries.map((entry) => {
            switch (entry.kind) {
              case 'separator':
                return <MenuSeparator key={entry.id} />;
              case 'submenu':
                return (
                  <MenuSubMenu key={entry.id} label={entry.label} icon={entry.icon}>
                    {entry.items.map(renderChoice)}
                  </MenuSubMenu>
                );
              case 'request':
                return (
                  <MenuItem key={entry.id} icon={entry.icon} onSelect={() => raise(entry)}>
                    {entry.label}
                  </MenuItem>
                );
              case 'verb':
                return renderVerb(entry);
              case 'action':
                return renderAction(entry);
            }
            // A new entry kind with no case above would render as undefined, which
            // React rejects with an error naming this component rather than the
            // row. The annotation makes it a build failure instead.
            const unhandled: never = entry;
            throw new Error(`[notes] no renderer for block menu entry ${JSON.stringify(unhandled)}`);
          })}
        </MenuContent>
      </Menu>
    </div>
  ) : null;

  const ghost = dragging && drag.handle ? (
    <div
      ref={drag.ghostRef}
      className="pointer-events-none fixed left-0 top-0 z-[999] inline-flex h-8 max-w-[300px] items-center gap-2 rounded-pop bg-surface-float pl-2 pr-2.5 text-[13px] text-ink shadow-pop"
    >
      <AppIcon name={drag.handle.icon} size={15} className="shrink-0 text-ink-3" />
      <span className="min-w-0 truncate">{drag.handle.preview}</span>
      {drag.handle.count > 1 ? (
        <span className="ml-0.5 shrink-0 rounded-[4px] bg-frame-active px-1.5 text-[11.5px] font-medium tabular-nums text-ink-2">
          {drag.handle.count}
        </span>
      ) : null}
    </div>
  ) : null;

  const line = dragging && drag.target ? (
    <div
      className="notes-drop-line pointer-events-none fixed z-[998]"
      data-vertical={drag.target.kind === 'split' ? '' : undefined}
      style={{
        top: drag.target.line.top,
        left: drag.target.line.left,
        width: drag.target.line.width,
        height: drag.target.line.height,
      }}
    />
  ) : null;

  return (
    <>
      {overlay}
      {createPortal(
        <>
          {ghost}
          {line}
        </>,
        document.body,
      )}
      <Announcer message={announcement} />
    </>
  );
}
