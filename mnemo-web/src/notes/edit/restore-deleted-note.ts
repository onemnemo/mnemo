// Brings a note deleted elsewhere back out of the trash.

import type { QueryClient } from '@tanstack/react-query';

import { fetchTrash, restoreEntries, trashKey } from '@/trash/api';
import { notesKey } from '../api';

/** Returns false when the trash holds no entry for the note, as after a permanent delete. */
export async function restoreDeletedNote(client: QueryClient, noteId: string): Promise<boolean> {
  const page = await fetchTrash({ kind: 'note', limit: 200 });
  const entry = page.entries.find((candidate) => candidate.itemId === noteId);
  if (!entry) return false;

  await restoreEntries([entry.id]);
  await Promise.all([
    client.invalidateQueries({ queryKey: trashKey }),
    client.invalidateQueries({ queryKey: notesKey }),
  ]);
  return true;
}
