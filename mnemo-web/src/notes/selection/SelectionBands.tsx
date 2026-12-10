import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { RefObject } from 'react';
import type { EditorView } from 'prosemirror-view';

import type { BlockRegistry } from '../editor/registry/build';
import { rowRects } from '../editor/windowing/row-rects';
import { SHELL_ATTRIBUTE } from '../editor/windowing/shell-views';
import { getBlockSelection, subscribeBlockSelection } from './block-selection-plugin';
import { coveredBlockRanges } from './delete-selected';
import { firstRowTouching, lastRowTouching, marqueeRows } from './marquee-hit';
import { selectionBands, type Band, type Rect } from './selection-bands';

// Past the rounded corners, which must stay out of sight on a clamped edge.
const OVERSCAN = 24;

interface Entry {
  readonly rect: Rect;
  readonly row: number;
}

function toRect(el: Element): Rect {
  const r = el.getBoundingClientRect();
  const frame = el.matches('.notes-table') ? el.querySelector('.notes-table-frame') : null;
  const f = frame?.getBoundingClientRect();
  if (f && f.height > 0) return { top: f.top, bottom: f.bottom, left: r.left, right: r.right };
  return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
}

function measureBands(
  view: EditorView,
  registry: BlockRegistry,
  container: HTMLElement,
): Band[] {
  const selected = getBlockSelection(view.state).selected;
  if (selected.size === 0) return [];

  const root = view.dom;
  const rows = marqueeRows(view.state.doc, registry);
  const count = Math.min(root.children.length, rows.length);
  if (count === 0) return [];

  const rectOf = rowRects(view);
  const bounds = container.getBoundingClientRect();
  const first = Math.max(0, firstRowTouching(count, (index) => rectOf(index).bottom, bounds.top) - 1);
  const last = Math.min(count - 1, lastRowTouching(count, (index) => rectOf(index).top, bounds.bottom) + 1);

  let plan: ReturnType<typeof coveredBlockRanges> | null = null;
  const coveredWithin = (from: number, to: number) => {
    plan ??= coveredBlockRanges(view.state.doc, registry, selected);
    return plan.filter((range) => range.from >= from && range.from < to);
  };

  const entries: Entry[] = [];
  for (let index = first; index <= last; index++) {
    const row = rows[index];
    const el = root.children[index];
    // A shell has no content to size a partial band from, so the whole row stands in until the block is live.
    const shell = el.hasAttribute(SHELL_ATTRIBUTE);
    if (row.sids.length > 0 && row.sids.every((sid) => selected.has(sid))) {
      entries.push({ rect: shell ? rectOf(index) : toRect(el), row: index });
      continue;
    }
    if (!row.sids.some((sid) => selected.has(sid))) continue;
    // A partly covered row follows the delete plan so the highlight matches Backspace.
    const end = rows[index + 1]?.pos ?? view.state.doc.content.size;
    if (shell) {
      entries.push({ rect: rectOf(index), row: index });
      continue;
    }
    for (const range of coveredWithin(row.pos, end)) {
      const block = view.nodeDOM(range.from);
      if (block instanceof HTMLElement) entries.push({ rect: toRect(block), row: index });
    }
  }

  return selectionBands(
    entries.map((entry) => entry.rect),
    (index) => entries[index + 1].row - entries[index].row <= 1,
  );
}

// A band that covers the whole pane keeps the same box while the note scrolls under it, so nothing is drawn again.
function clampToPane(bands: readonly Band[], pane: DOMRect): Band[] {
  return bands.map((band) => {
    const top = Math.max(band.top, pane.top - OVERSCAN);
    const bottom = Math.min(band.top + band.height, pane.bottom + OVERSCAN);
    return { ...band, top, height: Math.max(0, bottom - top) };
  });
}

function sameRect(a: DOMRect | null, b: DOMRect): boolean {
  return a !== null && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}

function sameBands(a: readonly Band[], b: readonly Band[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (band, index) =>
        band.top === b[index].top &&
        band.height === b[index].height &&
        band.left === b[index].left &&
        band.width === b[index].width &&
        band.roundTop === b[index].roundTop &&
        band.roundBottom === b[index].roundBottom,
    )
  );
}

export function SelectionBands({
  view,
  registry,
  scrollRef,
}: {
  view: EditorView;
  registry: BlockRegistry;
  scrollRef: RefObject<HTMLElement | null>;
}) {
  const [bands, setBands] = useState<Band[]>([]);
  const [clip, setClip] = useState<DOMRect | null>(null);
  const frame = useRef<number | null>(null);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;

    const paint = () => {
      frame.current = null;
      const pane = container.getBoundingClientRect();
      setClip((prev) => (sameRect(prev, pane) ? prev : pane));
      const next = clampToPane(measureBands(view, registry, container), pane);
      setBands((prev) => (sameBands(prev, next) ? prev : next));
    };

    const schedule = () => {
      frame.current ??= requestAnimationFrame(paint);
    };

    paint();
    // Selection changes paint at once. Only geometry changes are throttled because they arrive in bursts.
    const stop = subscribeBlockSelection(view, paint);
    // Capture phase so nested scrollers such as code blocks and wide tables also repaint.
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => {
      stop();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [view, registry, scrollRef]);

  if (bands.length === 0 || !clip) return null;
  return createPortal(
    <div
      aria-hidden
      className="pointer-events-none fixed z-[20] overflow-hidden"
      style={{ left: clip.left, top: clip.top, width: clip.width, height: clip.height }}
    >
      {bands.map((band, index) => (
        <div
          key={index}
          className="notes-selection-band absolute"
          data-round-top={band.roundTop ? '' : undefined}
          data-round-bottom={band.roundBottom ? '' : undefined}
          style={{
            left: band.left - clip.left,
            top: band.top - clip.top,
            width: band.width,
            height: band.height,
          }}
        />
      ))}
    </div>,
    document.body,
  );
}
