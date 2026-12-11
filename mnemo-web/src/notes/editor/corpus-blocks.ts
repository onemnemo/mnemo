import type { DatabaseSync } from 'node:sqlite';

/** The raw blocks of a stored note for the corpus gates. A long note keeps them in rows. Null when it has no block list. */
export function storedBlocks(db: DatabaseSync, noteId: string, blocks: unknown): unknown[] | null {
  if (Array.isArray(blocks)) return blocks;
  if (blocks === null || typeof blocks !== 'object') return null;
  const order = db.prepare('SELECT Sids FROM NoteBlockOrder WHERE NoteId = ?').get(noteId) as { Sids: string };
  const row = db.prepare('SELECT Value FROM NoteBlocks WHERE NoteId = ? AND Sid = ?');
  return (JSON.parse(order.Sids) as string[]).map(
    (entry) => JSON.parse((row.get(noteId, entry.split(' ')[0] ?? '') as { Value: string }).Value) as unknown,
  );
}
