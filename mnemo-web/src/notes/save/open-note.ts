// Saves an open note from outside its editor, for an action on the server that reads the stored note.

import type { SaveResult } from '../authority/authority';

type Save = () => Promise<SaveResult | void>;

const saves = new Map<string, Set<Save>>();

/** Returns the unregister. A note open in two places registers twice. */
export function registerOpenNote(noteId: string, save: Save): () => void {
  const held = saves.get(noteId) ?? new Set();
  saves.set(noteId, held.add(save));
  return () => {
    held.delete(save);
    if (held.size === 0 && saves.get(noteId) === held) saves.delete(noteId);
  };
}

/** Never rejects. False when an edit could not be stored, so the stored note is older than the open one. */
export async function saveOpenNote(noteId: string): Promise<boolean> {
  const results = await Promise.allSettled([...(saves.get(noteId) ?? [])].map((save) => save()));
  return results.every((result) => result.status === 'fulfilled' && isStored(result.value));
}

function isStored(result: SaveResult | void): boolean {
  return !result || result.status === 'saved' || result.status === 'skipped';
}

/** For an action that can reach more notes than it names, such as an export with the pages below a note. */
export async function saveOpenNotes(): Promise<boolean> {
  return (await Promise.all([...saves.keys()].map(saveOpenNote))).every(Boolean);
}
