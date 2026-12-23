// A note takes edits in one place at a time, since two editors would each save over the other. The page comes first.
// The side peek saves and closes its editor when the page opens, and the page waits for that before it reads the text.

import { useSyncExternalStore } from 'react';

export type NotePlace = 'page' | 'peek';

const held: Record<NotePlace, Map<string, number>> = { page: new Map(), peek: new Map() };
const listeners = new Set<() => void>();

/** Returns the release, which counts once however often it is called. */
export function holdNote(place: NotePlace, noteId: string): () => void {
  const counts = held[place];
  counts.set(noteId, (counts.get(noteId) ?? 0) + 1);
  listeners.forEach((listener) => listener());
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (counts.get(noteId) ?? 1) - 1;
    if (left > 0) counts.set(noteId, left);
    else counts.delete(noteId);
    listeners.forEach((listener) => listener());
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether the note is open there, or was and is still being saved. */
export function useNoteHeld(place: NotePlace, noteId: string): boolean {
  return useSyncExternalStore(subscribe, () => held[place].has(noteId));
}
