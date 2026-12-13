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
  const note = noteId ? notes.find((n) => n.id === noteId) : undefined;
  if (!note) return [{ label: rootLabel, icon: NOTES_ICON }];

  return buildBreadcrumb({ note, notes, folders, untitled }).map<Crumb>((seg) =>
    seg.kind === 'note' && !seg.current ? { label: seg.title, href: `#/notes/${seg.id}` } : { label: seg.title },
  );
}
