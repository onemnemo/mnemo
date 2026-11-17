import type { NoteSummaryDto } from '@/api/types';
import type { LibraryFolder } from '@/library/types';

export type OverviewSort = 'edited' | 'name';

export const OVERVIEW_SORTS: readonly OverviewSort[] = ['edited', 'name'];

/** One page as the overview draws it, with the derived fields worked out once per list. */
export interface OverviewRow {
  id: string;
  title: string;
  /** The title in lower case, so a keystroke in the search box is one `includes` per page. */
  haystack: string;
  icon: string | null;
  cover: string | null;
  tags: readonly string[];
  folderName: string;
  modifiedAt: string;
  modifiedMs: number;
  favourite: boolean;
}

const MAX_DEPTH = 64;

/** A subpage lives with its root page, so the folder shown is the root ancestor's. */
export function buildOverviewRows(
  notes: readonly NoteSummaryDto[],
  folders: readonly LibraryFolder[],
  untitled: string,
): OverviewRow[] {
  const byId = new Map<string, NoteSummaryDto>();
  for (const note of notes) byId.set(note.id, note);
  const folderNames = new Map<string, string>();
  for (const folder of folders) folderNames.set(folder.id, folder.name);

  return notes.map((note) => {
    let root = note;
    for (let depth = 0; root.parentNoteId && depth < MAX_DEPTH; depth += 1) {
      const parent = byId.get(root.parentNoteId);
      if (!parent) break;
      root = parent;
    }
    const title = note.title.trim() || untitled;
    const modifiedMs = Date.parse(note.modifiedAt);
    return {
      id: note.id,
      title,
      haystack: title.toLocaleLowerCase(),
      icon: note.emoji,
      cover: note.cover,
      tags: note.tags ?? [],
      folderName: (root.folderId && folderNames.get(root.folderId)) || '',
      modifiedAt: note.modifiedAt,
      modifiedMs: Number.isNaN(modifiedMs) ? 0 : modifiedMs,
      favourite: note.isFavorite,
    };
  });
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Pages whose title holds the search text, in the chosen order. Edited is newest first. */
export function filterAndSort(rows: readonly OverviewRow[], search: string, sort: OverviewSort): OverviewRow[] {
  const needle = search.trim().toLocaleLowerCase();
  const kept = needle ? rows.filter((row) => row.haystack.includes(needle)) : rows.slice();
  if (sort === 'name') return kept.sort((a, b) => collator.compare(a.title, b.title) || b.modifiedMs - a.modifiedMs);
  return kept.sort((a, b) => b.modifiedMs - a.modifiedMs || collator.compare(a.title, b.title));
}

/** The newest few pages, picked in one pass so a long list is not sorted twice. */
export function recentRows(rows: readonly OverviewRow[], count: number): OverviewRow[] {
  const top: OverviewRow[] = [];
  for (const row of rows) {
    if (top.length === count && row.modifiedMs <= top[count - 1].modifiedMs) continue;
    let at = top.length;
    while (at > 0 && top[at - 1].modifiedMs < row.modifiedMs) at -= 1;
    top.splice(at, 0, row);
    if (top.length > count) top.pop();
  }
  return top;
}
