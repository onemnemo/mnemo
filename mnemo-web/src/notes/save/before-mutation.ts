import { ApiError } from '@/api/client';
import { queryClient } from '@/app/query-client';
import { useI18nStore } from '@/i18n/store';
import { createTranslate } from '@/i18n/translate';
import { foldersKey, libraryItemsKey } from '@/library/keys';
import type { LibraryFolder, LibraryItem } from '@/library/types';
import { saveOpenNote, saveOpenNotes } from './open-note';

interface Target {
  noteIds?: readonly string[];
  databaseIds?: readonly string[];
  folderId?: string;
}

// A copy or deletion can reach an open child page. Include it when its ancestry is unknown.
function affectedPages(target: Target) {
  const roots = new Set(target.noteIds);
  const items = queryClient.getQueryState<LibraryItem[]>(libraryItemsKey);
  const folders = queryClient.getQueryState<LibraryFolder[]>(foldersKey);
  let pages: Map<string, LibraryItem> | undefined;
  let parents: Map<string, string | null> | undefined;

  return (id: string): boolean => {
    if (roots.has(id) || !items?.data || items.isInvalidated || items.fetchStatus !== 'idle') return true;
    pages ??= new Map(items.data.filter((item) => item.kind === 'note').map((item) => [item.id, item]));
    const seen = new Set<string>();
    let page = pages.get(id);
    while (page) {
      if (roots.has(page.id) || seen.has(page.id)) return true;
      if (page.databaseId && target.databaseIds?.includes(page.databaseId)) return true;
      seen.add(page.id);
      if (!page.parentNoteId) break;
      if (roots.has(page.parentNoteId)) return true;
      page = pages.get(page.parentNoteId);
    }
    if (!page) return true;
    if (!target.folderId) return false;
    if (!folders?.data || folders.isInvalidated || folders.fetchStatus !== 'idle') return true;
    parents ??= new Map(folders.data.map((folder) => [folder.id, folder.parentId]));
    seen.clear();
    let folder = page.folderId;
    while (folder) {
      if (folder === target.folderId || seen.has(folder)) return true;
      seen.add(folder);
      const parent = parents.get(folder);
      if (parent === undefined) return true;
      folder = parent;
    }
    return false;
  };
}

export async function requireSavedNotes(target: Target | string): Promise<void> {
  const saved = typeof target === 'string' ? await saveOpenNote(target) : await saveOpenNotes(affectedPages(target));
  if (saved) return;
  const t = createTranslate(useI18nStore.getState().bundle);
  throw new ApiError(t('Notes', 'SaveStateFailed'), 0, 'note_unsaved');
}
