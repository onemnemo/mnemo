import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RefObject } from 'react';
import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';

import { AppIcon } from '@/components/icon/AppIcon';
import type { DragPress } from '@/lib/dnd/usePointerDrag';
import { cn } from '@/lib/utils';
import { Menu, MenuContent, MenuTrigger } from '@/components/ui/menu';
import { useT } from '@/i18n/useT';

import { deepestBlockAt } from '../pipeline/block-locate';
import { blockChildrenOf } from '../blocks/shared';
import type { BlockRegistry } from '../registry/build';
import { clearBlockSelection, getBlockSelection, setBlockSelection } from '../../selection/block-selection-plugin';
import { markedRun, registerBlockKeyAnnouncer } from '../commands/block-keys';
import { applyGrip, gripIntent } from '../../selection/grip-selection';
import { sidsWithin } from '../../selection/block-selection';
import { BlockMenuEntries } from './BlockMenuEntries';
import { DragGhost } from './DragGhost';
import { useBlockDrag, type BlockDragHandle } from './useBlockDrag';
import { insertBlockBelow, locateBlock, type BlockLocation } from './block-commands';
import { openInsertMenu } from '../slash';
import type { Rect } from '../floating/position';
import { registerBlockDragPress } from './block-drag-bridge';
import { setDragMarks } from './drag-marks';
import {
  blockIcon,
  blockLabel,
  blockMenuItems,
  blockPreview,
  runBlockAction,
  runBlockRequest,
  runBlockVerb,
  type BlockMenuAction,
  type BlockMenuRequest,
  type BlockMenuVerb,
} from './block-menu-items';
import { calloutIconRequest } from './callout-icon-request';
import {
  CHROME_HEIGHT,
  chromeMinLeft,
  chromeRowGeometry,
  chromeRowTop,
  rowTopForLine,
  type ChromeRow,
  type FirstLine,
} from './chrome-row';
import { firstLineBox, rowReserve } from './first-line';
import { Announcer } from './Announcer';
import { useAnnouncer } from './useAnnouncer';
import { COLUMN_SPLITTER, useSplitterBars } from './useSplitterBars';

// One floating layer rather than a widget per block because content-visibility containment clips anything drawn in a block's left gutter.

const PROBE_INSET = 8;

const CORRIDOR_MARGIN = 4;

const CHROME_BUTTON =
  'grid h-6 w-[22px] place-items-center rounded-md text-ink-4 transition-colors hover:bg-frame-hover hover:text-ink-2 aria-expanded:bg-frame-active aria-expanded:text-ink-2 active:bg-frame-active';

/**
 * Whether an element is the body of a database table below its title and tab band. The table draws its own row
 * controls in the margin of the block handle. The handle therefore serves the band only. A database that is still
 * loading has no band and keeps the handle along its whole height.
 */
function overDatabaseBody(el: Element): boolean {
  const block = el.closest('.notes-database-block');
  if (!block || block.querySelector('[data-database-band]') === null) return false;
  return el.closest('[data-database-band]') === null;
}

interface ActiveBlock {
  pos: number;
  node: PMNode;
  depth: number;
  topIndex: number;
  dom: HTMLElement;
  rect: DOMRect;
  rootLeft: number;
  line: FirstLine;
  /** Hover must re-resolve when the pointer moves onto a child block. */
  hasNestedBlocks: boolean;
  /** A pos is only valid against the document it was read from. */
  doc: PMNode;
}

type Clip = { top: number; bottom: number } | null;

// A block outside the note draws no row. Its position does not matter.
function outside(rect: DOMRect, clip: Clip): boolean {
  return clip !== null && clip.bottom - clip.top >= CHROME_HEIGHT && (rect.bottom <= clip.top || rect.top >= clip.bottom);
}

function sameClip(a: Clip, b: Clip): boolean {
  return a === b || (a !== null && b !== null && a.top === b.top && a.bottom === b.bottom);
}

// Typing in a block gives it a new node with the same type and attributes. The row reads nothing else from the
// node. An open menu keeps the exact node in case it ever reads more.
function sameBlock(a: ActiveBlock, b: ActiveBlock, menuOpen: boolean): boolean {
  if (a.node === b.node) return true;
  return !menuOpen && a.node.type === b.node.type && a.node.attrs === b.node.attrs;
}

function sameActive(a: ActiveBlock | null, b: ActiveBlock | null, clip: Clip, menuOpen: boolean): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (
    !sameBlock(a, b, menuOpen) ||
    a.dom !== b.dom ||
    a.pos !== b.pos ||
    a.depth !== b.depth ||
    a.topIndex !== b.topIndex ||
    a.hasNestedBlocks !== b.hasNestedBlocks
  ) {
    return false;
  }
  if (outside(a.rect, clip) && outside(b.rect, clip)) return true;
  return (
    a.rootLeft === b.rootLeft &&
    a.line.top === b.line.top &&
    a.line.height === b.line.height &&
    a.rect.left === b.rect.left &&
    a.rect.top === b.rect.top &&
    a.rect.width === b.rect.width &&
    a.rect.height === b.rect.height
  );
}

function topLevelElement(root: HTMLElement, target: EventTarget | null): HTMLElement | null {
  let el: Node | null = target instanceof Node ? target : null;
  while (el && el.parentNode !== root) el = el.parentNode;
  return el instanceof HTMLElement && el.parentNode === root ? el : null;
}

function posOfElement(view: EditorView, el: Element): number | null {
  try {
    const pos = view.posAtDOM(el, 0);
    if (pos >= 0) return pos;
  } catch {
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

/** The first line is measured when the row is placed. It is not measured on every hover and caret move. */
const UNMEASURED_LINE: FirstLine = { top: 0, height: 0 };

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

/** A stale record is re-found by its sid since a position only holds against its own document. */
function liveBlock(view: EditorView, registry: BlockRegistry, block: ActiveBlock): ActiveBlock | null {
  if (block.doc === view.state.doc) return block;
  const found = locateBlock(view.state, registry, block.pos, String(block.node.attrs.sid ?? ''));
  return found ? blockFromPos(view, registry, found.pos) : null;
}

/** A block inside a marked run of top-level siblings picks up the whole run. */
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
    icon: blockIcon(block.node, registry),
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
    icon: blockIcon(run.first.node, registry),
    count: last - first + 1,
  };
}

function rowOf(active: ActiveBlock): ChromeRow {
  return chromeRowGeometry({
    blockLeft: active.rect.left,
    rootLeft: active.rootLeft,
    reserve: rowReserve(active.dom),
  });
}

/** Applies only when the row is drawn over content since those pixels belong to another block. */
function inChromeCorridor(active: ActiveBlock, x: number, y: number): boolean {
  const row = rowOf(active);
  if (!row.overContent) return false;
  if (x < row.left - CORRIDOR_MARGIN || x > active.rect.left) return false;
  const top = rowTopForLine(active.line, row.height);
  return y >= top - CORRIDOR_MARGIN && y <= top + row.height + CORRIDOR_MARGIN;
}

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
  scrollRef: RefObject<HTMLElement | null>;
}) {
  const t = useT();
  const drag = useBlockDrag(view);
  const dragging = drag.handle !== null;

  const [active, setActive] = useState<ActiveBlock | null>(null);
  const [clip, setClip] = useState<{ top: number; bottom: number } | null>(null);
  // Set only on a change. A scroll frame that moves nothing then commits nothing.
  const shownRef = useRef<ActiveBlock | null>(null);
  const clipRef = useRef<{ top: number; bottom: number } | null>(null);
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

  // The menu takes focus. Hover and caret would otherwise read that as leaving.
  const pinned = menuOpen;

  const gripRef = useRef<HTMLButtonElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  /** Closing the menu restores focus to the grip. That would undo a verb that already moved the caret. */
  const itemRanRef = useRef(false);
  const activeRef = useRef<ActiveBlock | null>(null);
  const hoveredRef = useRef<ActiveBlock | null>(null);
  const hoveredElRef = useRef<Element | null>(null);
  const caretRef = useRef<ActiveBlock | null>(null);
  const overChromeRef = useRef(false);
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** A column splitter is being dragged. The gutter stays hidden as the lanes reflow under it. */
  const onSplitterRef = useRef(false);
  // A row unmounting under the pointer gets no pointer leave so its going clears the flag.
  const setOverlay = useCallback((el: HTMLDivElement | null) => {
    overlayRef.current = el;
    if (!el) overChromeRef.current = false;
  }, []);

  const show = useCallback(
    (next: ActiveBlock | null, bounds: Clip) => {
      if (sameActive(shownRef.current, next, bounds, pinned)) return;
      shownRef.current = next;
      setActive(next);
    },
    [pinned],
  );

  const refresh = useCallback(() => {
    if (dragging) return;
    if (onSplitterRef.current) {
      activeRef.current = null;
      show(null, null);
      return;
    }
    // Hover takes priority over the caret unless a menu pins the handle to its block.
    let chosen = pinned ? activeRef.current : (hoveredRef.current ?? caretRef.current);
    if (chosen && chosen.doc !== view.state.doc) {
      chosen = liveBlock(view, registry, chosen);
      if (pinned) activeRef.current = chosen;
      else if (hoveredRef.current) hoveredRef.current = chosen;
      else caretRef.current = chosen;
    }
    if (!chosen || !chosen.dom.isConnected) {
      activeRef.current = null;
      show(null, null);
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
    const bounds = scrollRef.current?.getBoundingClientRect();
    const nextClip = bounds ? { top: bounds.top, bottom: bounds.bottom } : null;
    if (!sameClip(clipRef.current, nextClip)) {
      clipRef.current = nextClip;
      setClip(nextClip);
    }
    show(next, clipRef.current);
  }, [dragging, pinned, view, registry, scrollRef, show]);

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
      if (event.target instanceof Node && overlayRef.current?.contains(event.target)) return;
      // The corridor between a block and its row keeps the block being reached for. It is drawn over a neighbouring cell.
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
      // In the margin the row is hovered so the block is read at the start of the text column.
      const el =
        event.clientX >= bounds.left
          ? event.target instanceof Element
            ? event.target
            : null
          : document.elementFromPoint(bounds.left + PROBE_INSET, event.clientY);
      // Gaps and the splitter resolve to no position so the row keeps its block.
      if (!el || el === root || !root.contains(el) || el.closest(COLUMN_SPLITTER)) return;
      if (overDatabaseBody(el)) {
        hoveredElRef.current = null;
        hoveredRef.current = null;
        scheduleClear();
        return;
      }
      if (el === hoveredElRef.current) return;
      hoveredElRef.current = el;
      // A block with nested blocks must re-resolve since the pointer may be on a child.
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
      if (hovered && hoveredRef.current && hovered.pos === hoveredRef.current.pos && hovered.doc === hoveredRef.current.doc) {
        return;
      }
      refresh();
    };
    const onCaret = () => {
      caretRef.current = blockFromPos(view, registry, view.state.selection.head);
      if (hoveredRef.current === null) refresh();
    };

    // Listens on the document because the hover band reaches past the editor box.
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

  // The ghost is pinned to the cursor in the frame it appears. It never paints at 0,0.
  useLayoutEffect(() => {
    if (dragging) drag.placeGhost();
  });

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

  useEffect(() => {
    if (!dragging) refresh();
  }, [dragging, refresh]);

  useEffect(() => {
    let frame: number | null = null;
    const onGeometry = () => {
      frame ??= requestAnimationFrame(() => {
        frame = null;
        refresh();
      });
    };
    window.addEventListener('scroll', onGeometry, true);
    window.addEventListener('resize', onGeometry);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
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
      // Positions from the old document are stale so the record is re-derived.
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
      // The verb moves focus and that dismisses the menu. The close handler reads this flag.
      itemRanRef.current = true;
      const done = () => {
        refresh();
        if (verb.announce !== null) announce(verb.announce);
      };
      if (!runBlockVerb(view, registry, target, verb, done)) itemRanRef.current = false;
    },
    [view, registry, announce, refresh],
  );

  const runAction = useCallback(
    (action: BlockMenuAction) => {
      const current = activeRef.current;
      if (!current) return;
      const target = { pos: current.pos, sid: String(current.node.attrs.sid ?? '') };
      // An action that opens its own window takes focus before this returns.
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

  /** It reads its inputs from a ref so the registration is made once per view. */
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

  // Sibling context for the menu's disabled states. Commands re-locate the block.
  const menuLocation =
    handleBlock && menuOpen
      ? locateBlock(view.state, registry, handleBlock.pos, String(handleBlock.node.attrs.sid ?? ''))
      : null;

  const menuEntries =
    handleBlock && menuOpen
      ? blockMenuItems({ state: view.state, registry, node: handleBlock.node, location: menuLocation, t })
      : [];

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

  const rowBlockDom = row && rowTop !== null && !dragging ? handleBlock?.dom : undefined;
  const rowLeft = row?.left ?? 0;
  const rowWidth = row?.width ?? 0;
  const rowHeight = row?.height ?? 0;
  useSplitterBars({ rowBlockDom, rowTop, rowLeft, rowWidth, rowHeight });

  /** It moves between blocks without animating so the same control does not glide down the page. */
  const overlay = handleBlock && handle && row && rowTop !== null && !dragging ? (
    <div
      ref={setOverlay}
      // The strip beside the buttons is marked as page. A marquee can start there.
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
      {/* Neither button is a tab stop. The grip still takes focus back when its menu closes. */}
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
          // The record can predate an edit. The block is re-found before the drag starts.
          const fresh = liveBlock(view, registry, handleBlock);
          if (fresh) drag.press(event, handleFor(view, registry, fresh, t));
        }}
        onClick={(event) => {
          if (drag.suppressClick(handle.sid)) {
            event.preventDefault();
            return;
          }
          // The position is re-verified against the live document so a stale one cannot select another block.
          const intent = gripIntent(event);
          const loc = locateBlock(view.state, registry, handleBlock.pos, handle.sid);
          if (!loc) return;
          const current = getBlockSelection(view.state);
          const next = applyGrip(view.state.doc, registry, current, loc.pos, loc.node, intent);
          // The grip announces nothing because the other live region already does.
          if (next !== current) setBlockSelection(view, next);
          if (intent === 'select') {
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
          // A row that ran or opened a layer already moved focus so it is not taken back here.
          if (itemRanRef.current || calloutIconRequest() !== null) return;
          requestAnimationFrame(() => gripRef.current?.focus());
        }}
      >
        <MenuTrigger asChild>
          <span aria-hidden className="pointer-events-none absolute bottom-0 right-0 h-0 w-0" />
        </MenuTrigger>
        <MenuContent align="start" opensDialog={() => itemRanRef.current}>
          <BlockMenuEntries
            entries={menuEntries}
            view={view}
            onVerb={runVerb}
            onAction={runAction}
            onRequest={raise}
          />
        </MenuContent>
      </Menu>
    </div>
  ) : null;

  const ghost =
    dragging && drag.handle ? (
      <DragGhost ref={drag.ghostRef} icon={drag.handle.icon} label={drag.handle.preview} count={drag.handle.count} />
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
