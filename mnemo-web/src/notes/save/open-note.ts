// Saves an open note from outside its editor, for an action on the server that reads the stored note.

const saves = new Map<string, Set<() => Promise<unknown>>>();

/** Returns the unregister. A note open in two places registers twice. */
export function registerOpenNote(noteId: string, save: () => Promise<unknown>): () => void {
  const held = saves.get(noteId) ?? new Set();
  saves.set(noteId, held.add(save));
  return () => {
    held.delete(save);
    if (held.size === 0 && saves.get(noteId) === held) saves.delete(noteId);
  };
}

/** Settles once the last edit is stored or has failed, which the note's own save state shows. */
export async function saveOpenNote(noteId: string): Promise<void> {
  await Promise.allSettled([...(saves.get(noteId) ?? [])].map((save) => save()));
}
