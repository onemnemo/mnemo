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

  const root: Crumb = { label: rootLabel, icon: NOTES_ICON, href: '#/notes' };
  const segments = buildBreadcrumb({ note, notes, folders, untitled });
  const rest = segments.map<Crumb>((seg, index) => {
    const last = index === segments.length - 1;
    if (seg.kind === 'note' && !last) return { label: seg.label, href: `#/notes/${seg.id}` };
    return { label: seg.label };
  });
  return [root, ...rest];
}
