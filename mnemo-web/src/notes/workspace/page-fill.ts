import { useCallback, useLayoutEffect, useState, useSyncExternalStore, type RefObject } from 'react';

import type { NoteSummaryDto } from '@/api/types';

import { usePageDatabaseId } from '../api';

/**
 * The page of a database fills the window until the user picks the note width. The choice is kept on this device.
 */
const PREFIX = 'mnemo.database-note-width.';
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function hasNoteWidth(databaseId: string): boolean {
  try {
    return localStorage.getItem(PREFIX + databaseId) !== null;
  } catch {
    return false;
  }
}

function setNoteWidth(databaseId: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(PREFIX + databaseId, '1');
    else localStorage.removeItem(PREFIX + databaseId);
  } catch {
    // Without storage the page stays filled.
  }
  for (const listener of listeners) listener();
}

export interface PageFill {
  readonly databaseId: string;
  readonly filled: boolean;
  readonly toggle: () => void;
}

/** How wide the page of a database is. Null for any other note. The note list has this before the note is read. */
export function usePageFill(noteId: string, note: NoteSummaryDto | undefined): PageFill | null {
  const listed = usePageDatabaseId(noteId);
  const databaseId = (listed === undefined ? note?.pageDatabaseId : listed) ?? null;
  const filled = useSyncExternalStore(subscribe, () => databaseId !== null && !hasNoteWidth(databaseId));
  const toggle = useCallback(() => {
    if (databaseId !== null) setNoteWidth(databaseId, filled);
  }, [databaseId, filled]);
  return databaseId === null ? null : { databaseId, filled, toggle };
}

/** Whether the pane is wider than a note, so the two widths differ. */
export function useWiderThan(ref: RefObject<HTMLElement | null>, width: number, watch: boolean): boolean {
  const [wider, setWider] = useState(false);
  useLayoutEffect(() => {
    const pane = ref.current;
    if (!watch || !pane) return;
    const measure = () => setWider(pane.clientWidth > width);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [ref, width, watch]);
  return watch && wider;
}
