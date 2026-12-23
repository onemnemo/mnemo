// Brings a note deleted elsewhere back out of the trash.

import type { QueryClient } from '@tanstack/react-query';

import { apiFetch } from '@/api/client';
import { restoreEntries, trashKey } from '@/trash/api';
import { notesKey } from '../api';

/** Returns false when the trash holds no entry for the note, as after a permanent delete. */
export async function restoreDeletedNote(client: QueryClient, noteId: string): Promise<boolean> {
  // A page below a deleted one is held by that page's entry, and comes back with it.
  const { entryId } = await apiFetch<{ entryId: string | null }>(`/notes/${encodeURIComponent(noteId)}/trash-entry`);
  if (!entryId) return false;

  await restoreEntries([entryId]);
  await Promise.all([
    client.invalidateQueries({ queryKey: trashKey }),
    client.invalidateQueries({ queryKey: notesKey }),
  ]);
  return true;
}
