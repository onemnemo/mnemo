import { useEffect, useLayoutEffect, useRef } from 'react';

import { splitterBarY } from './chrome-row';

/** A row's cell, and the divider drawn between two of them. */
const COLUMN_GROUP = '[data-two-column]';
export const COLUMN_SPLITTER = '.notes-column-splitter';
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

interface SplitterBarsOptions {
  /** The block the row sits beside, or undefined while no row is drawn. */
  rowBlockDom: HTMLElement | undefined;
  rowTop: number | null;
  rowLeft: number;
  rowWidth: number;
  rowHeight: number;
}

/** Moves the bar of any splitter the chrome row sits over up or down clear of the row, and puts it back after. */
export function useSplitterBars({ rowBlockDom, rowTop, rowLeft, rowWidth, rowHeight }: SplitterBarsOptions): void {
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
}
