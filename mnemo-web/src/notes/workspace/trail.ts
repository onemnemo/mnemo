import type { Crumb } from '@/nav/trail';
import type { NoteFolderDto, NoteSummaryDto } from '@/api/types';

import { buildBreadcrumb } from './breadcrumb-model';

const NOTES_ICON = 'notebook-text';

export function notesTrailCrumbs({
  noteId,
  notes,
  folders,
  rootLabel,
  untitled,
}: {
  noteId?: string;
  notes: readonly NoteSummaryDto[];
  folders: readonly NoteFolderDto[];
  rootLabel: string;
  untitled: string;
}): Crumb[] {
  if (!noteId) return [{ label: rootLabel, icon: NOTES_ICON }];
  // Empty until the list has the note, so the bar does not flash the root crumb while it loads.
  const note = notes.find((n) => n.id === noteId);
  if (!note) return [];

  return buildBreadcrumb({ note, notes, folders, untitled }).map<Crumb>((seg) =>
    seg.kind === 'note' && !seg.current ? { label: seg.title, href: `#/notes/${seg.id}` } : { label: seg.title },
  );
}
