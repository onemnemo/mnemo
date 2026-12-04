import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { EditorView } from 'prosemirror-view';
import { TextSelection } from 'prosemirror-state';

import type { RefObject } from 'react';
import type { BlockRegistry } from '../editor/registry/build';
import { SHELL_ATTRIBUTE } from '../editor/windowing/shell-views';
import { type BlockSelection, sameBlockSelection } from './block-selection';
import { clearBlockSelection, getBlockSelection, setBlockSelection } from './block-selection-plugin';
import {
  bandFrom,
  firstRowTouching,
  lastRowTouching,
  marqueeRows,
  rectsIntersect,
  type Point,
} from './marquee-hit';
import { restoreTextSelection, suppressTextSelection } from '../../lib/dnd/drag-select';
import { holdCursor } from '../../lib/dnd/hold-cursor';

const START_THRESHOLD = 6;
const TEXT_COLUMN_INSET = 8;
const SCROLL_ZONE = 40;
const SCROLL_MIN_STEP = 9;
const SCROLL_MAX_STEP = 18;
const SCROLL_INTERVAL_MS = 50;

interface DragState {
  pointerId: number;
  anchor: Point;
  press: Point;
  pointer: Point;
  active: boolean;
  frame: number | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function BlockSelectionOverlay({
  view,
  registry,
  paneRef,
  scrollRef,
}: {
  view: EditorView;
  registry: BlockRegistry;
  paneRef: RefObject<HTMLElement | null>;
  scrollRef: RefObject<HTMLElement | null>;
}) {
  const [dragging, setDragging] = useState(false);
  const bandRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<DragState | null>(null);

  useEffect(() => {
    const container = scrollRef.current;
    const pane = paneRef.current;
    if (!container || !pane) return;
    let scrollTimer: ReturnType<typeof setInterval> | null = null;
    let releaseCursor: (() => void) | null = null;

    const toContent = (clientX: number, clientY: number): Point => {
      const rect = container.getBoundingClientRect();
      return { x: clientX - rect.left + container.scrollLeft, y: clientY - rect.top + container.scrollTop };
    };

    const paintAndSelect = () => {
      const state = drag.current;
      if (!state?.active) return;

      const rect = container.getBoundingClientRect();
      const band = bandFrom(state.anchor, toContent(state.pointer.x, state.pointer.y));

      // Hit testing must see the band unclamped so rows scrolled past the fold still count.
      const vBand = {
        left: band.left + rect.left - container.scrollLeft,
        right: band.right + rect.left - container.scrollLeft,
        top: band.top + rect.top - container.scrollTop,
        bottom: band.bottom + rect.top - container.scrollTop,
      };

      const bandEl = bandRef.current;
      if (bandEl) {
        const left = Math.max(vBand.left, rect.left);
        const top = Math.max(vBand.top, rect.top);
        const width = Math.max(0, Math.min(vBand.right, rect.right) - left);
        const height = Math.max(0, Math.min(vBand.bottom, rect.bottom) - top);
        bandEl.style.left = `${String(left)}px`;
        bandEl.style.top = `${String(top)}px`;
        bandEl.style.width = `${String(width)}px`;
        bandEl.style.height = `${String(height)}px`;
        bandEl.style.visibility = 'visible';
      }

      const root = view.dom;
      const rows = marqueeRows(view.state.doc, registry);
      const count = Math.min(root.children.length, rows.length);
      const rectOf = (index: number) => root.children[index].getBoundingClientRect();

      const first = firstRowTouching(count, (index) => rectOf(index).bottom, vBand.top);
      const last = lastRowTouching(count, (index) => rectOf(index).top, vBand.bottom);

      const selected = new Set<string>();
      let anchorSid: string | null = null;
      const add = (sids: readonly string[]) => {
        for (const sid of sids) {
          anchorSid ??= sid;
          selected.add(sid);
        }
      };
      for (let index = first; index <= last && index < count; index++) {
        const row = rows[index];
        if (!row.cellChildren) {
          if (rectsIntersect(vBand, rectOf(index))) add(row.sids);
          continue;
        }
        // A shell has no cells to test, so the band takes the whole row it crosses.
        if (root.children[index].hasAttribute(SHELL_ATTRIBUTE)) {
          if (rectsIntersect(vBand, rectOf(index))) for (const child of row.cellChildren) add(child.sids);
          continue;
        }
        for (const child of row.cellChildren) {
          const el = view.nodeDOM(child.pos);
          if (!(el instanceof HTMLElement)) continue;
          if (!rectsIntersect(vBand, el.getBoundingClientRect())) continue;
          add(child.sids);
        }
      }

      const selection: BlockSelection = { selected, anchorSid };
      if (view.state.selection.empty && sameBlockSelection(getBlockSelection(view.state), selection)) return;
      setBlockSelection(view, selection);
    };

    const scheduleFrame = () => {
      const state = drag.current;
      if (!state || state.frame !== null) return;
      state.frame = requestAnimationFrame(() => {
        if (drag.current) drag.current.frame = null;
        paintAndSelect();
      });
    };

    const autoScrollTick = () => {
      const state = drag.current;
      if (!state?.active) return;
      const rect = container.getBoundingClientRect();
      const y = state.pointer.y;

      let delta = 0;
      if (y < rect.top + SCROLL_ZONE) {
        const intensity = clamp((rect.top + SCROLL_ZONE - y) / SCROLL_ZONE, 0, 1);
        delta = -(SCROLL_MIN_STEP + (SCROLL_MAX_STEP - SCROLL_MIN_STEP) * intensity);
      } else if (y > rect.bottom - SCROLL_ZONE) {
        const intensity = clamp((y - (rect.bottom - SCROLL_ZONE)) / SCROLL_ZONE, 0, 1);
        delta = SCROLL_MIN_STEP + (SCROLL_MAX_STEP - SCROLL_MIN_STEP) * intensity;
      }
      if (delta === 0) return;

      const before = container.scrollTop;
      container.scrollTop = clamp(before + delta, 0, container.scrollHeight - container.clientHeight);
      if (container.scrollTop !== before) scheduleFrame();
    };

    const end = (focus: boolean) => {
      const state = drag.current;
      if (state?.frame !== null && state?.frame !== undefined) cancelAnimationFrame(state.frame);
      drag.current = null;
      if (scrollTimer !== null) {
        clearInterval(scrollTimer);
        scrollTimer = null;
      }
      restoreTextSelection();
      releaseCursor?.();
      releaseCursor = null;
      setDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onKey, true);
      container.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      // Focus moves to the editor so a following Delete or Escape reaches the block selection.
      if (focus && !view.hasFocus()) view.focus();
    };

    const clearNativeSelection = () => {
      document.getSelection()?.removeAllRanges();
      if (!view.state.selection.empty) {
        const { doc, selection } = view.state;
        view.dispatch(view.state.tr.setSelection(TextSelection.near(doc.resolve(selection.from))));
      }
    };

    const onMove = (event: PointerEvent) => {
      const state = drag.current;
      if (!state || event.pointerId !== state.pointerId) return;
      state.pointer = { x: event.clientX, y: event.clientY };

      const cur = toContent(event.clientX, event.clientY);
      const moved = Math.hypot(cur.x - state.anchor.x, cur.y - state.anchor.y) >= START_THRESHOLD;

      if (!state.active && !moved) return;

      if (!state.active) {
        state.active = true;
        releaseCursor = holdCursor('default', event.pointerId);
        setDragging(true);
        scrollTimer ??= setInterval(autoScrollTick, SCROLL_INTERVAL_MS);
      }
      scheduleFrame();
    };

    const onScroll = () => {
      if (drag.current?.active) scheduleFrame();
    };

    /** Probes just inside the text column because posAtCoords finds nothing outside the box. */
    const placeCaret = (point: Point): boolean => {
      const rootRect = view.dom.getBoundingClientRect();
      const left = clamp(point.x, rootRect.left + TEXT_COLUMN_INSET, rootRect.right - TEXT_COLUMN_INSET);
      const found = view.posAtCoords({ left, top: point.y });
      if (!found) return false;
      const { doc } = view.state;
      const pos = clamp(found.pos, 0, doc.content.size);
      view.dispatch(view.state.tr.setSelection(TextSelection.near(doc.resolve(pos))));
      return true;
    };

    const onUp = (event: PointerEvent) => {
      const state = drag.current;
      if (!state || event.pointerId !== state.pointerId) return;
      const placed = state.active ? false : placeCaret(state.press);
      end(state.active || placed);
    };

    const onCancel = (event: PointerEvent) => {
      if (!drag.current || event.pointerId !== drag.current.pointerId) return;
      clearBlockSelection(view);
      end(false);
    };

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearBlockSelection(view);
        end(false);
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary || drag.current) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (
        target.closest(
          'button, a, input, textarea, select, [role="button"], [role="menu"], [role="menuitem"], [role="tab"], .notes-column-splitter, .notes-table',
        )
      ) return;
      if (!container.contains(target) && !target.closest('[data-block-gutter]')) return;
      if (target.closest('.ProseMirror')) return;

      const fromGutterChrome = target.closest('[data-block-gutter]') !== null;
      if (!fromGutterChrome) clearBlockSelection(view);

      const root = view.dom;
      const first = root.firstElementChild;
      const last = root.lastElementChild;
      if (!first || !last) return;
      const containerRect = container.getBoundingClientRect();
      // clientWidth leaves out the scrollbar gutter. The gutter is not page margin.
      const contentRight = containerRect.left + container.clientWidth;
      if (event.clientX < containerRect.left || event.clientX > contentRight) return;
      const rootRect = root.getBoundingClientRect();
      const inLeftMargin = event.clientX <= rootRect.left;
      const inRightMargin = event.clientX >= rootRect.right && event.clientX <= contentRight;
      if (!inLeftMargin && !inRightMargin) return;
      if (
        event.clientY < first.getBoundingClientRect().top ||
        event.clientY > last.getBoundingClientRect().bottom
      ) return;

      if (fromGutterChrome) clearBlockSelection(view);
      event.preventDefault();
      suppressTextSelection();
      clearNativeSelection();

      drag.current = {
        pointerId: event.pointerId,
        anchor: toContent(event.clientX, event.clientY),
        press: { x: event.clientX, y: event.clientY },
        pointer: { x: event.clientX, y: event.clientY },
        active: false,
        frame: null,
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onKey, true);
      container.addEventListener('scroll', onScroll);
    };

    pane.addEventListener('pointerdown', onPointerDown);
    return () => {
      pane.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onKey, true);
      container.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (scrollTimer !== null) clearInterval(scrollTimer);
      const frame = drag.current?.frame;
      if (frame !== null && frame !== undefined) cancelAnimationFrame(frame);
      drag.current = null;
      restoreTextSelection();
      releaseCursor?.();
    };
  }, [view, registry, paneRef, scrollRef]);

  if (!dragging) return null;
  return createPortal(
    <div ref={bandRef} className="notes-marquee pointer-events-none fixed z-[21]" style={{ visibility: 'hidden' }} />,
    document.body,
  );
}
