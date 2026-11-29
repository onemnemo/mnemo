import type { NoteFolderDto, NoteSummaryDto } from '@/api/types';

import { storedAncestors } from '@/library/tree/note-hierarchy';
import { folderChain } from '@/library/tree-model';

export const MAX_SEGMENT_CHARS = 28;

export const MAX_VISIBLE_ITEMS = 4;

export interface BreadcrumbSegment {
  kind: 'folder' | 'note';
  id: string;
  title: string;
  label: string;
  truncated: boolean;
  current: boolean;
}

export interface EllipsisPiece {
  kind: 'ellipsis';
  hidden: BreadcrumbSegment[];
}

export type BreadcrumbPiece = BreadcrumbSegment | EllipsisPiece;

function truncate(title: string): { label: string; truncated: boolean } {
  if (title.length <= MAX_SEGMENT_CHARS) return { label: title, truncated: false };
  return { label: `${title.slice(0, MAX_SEGMENT_CHARS).trimEnd()}…`, truncated: true };
}

function segment(kind: 'folder' | 'note', id: string, title: string, current: boolean): BreadcrumbSegment {
  return { kind, id, title, ...truncate(title), current };
}

export interface BuildBreadcrumbOptions {
  note: NoteSummaryDto;
  folders: readonly NoteFolderDto[];
  notes: readonly NoteSummaryDto[];
  untitled: string;
}

export function buildBreadcrumb({ note, folders, notes, untitled }: BuildBreadcrumbOptions): BreadcrumbSegment[] {
  const notesById = new Map(notes.map((n) => [n.id, n]));
  const titleOf = (n: NoteSummaryDto) => n.title.trim() || untitled;

  const folderSegments = folderChain(note.folderId, folders).map((folder) =>
    segment('folder', folder.id, folder.name.trim() || untitled, false),
  );

  const noteChain = storedAncestors(note, notesById).map((parent) => segment('note', parent.id, titleOf(parent), false));

  return [...folderSegments, ...noteChain, segment('note', note.id, titleOf(note), true)];
}

export function collapseBreadcrumb(
  segments: readonly BreadcrumbSegment[],
  maxVisible: number = MAX_VISIBLE_ITEMS,
): BreadcrumbPiece[] {
  if (segments.length <= maxVisible) return [...segments];

  const first = segments[0];
  const parent = segments[segments.length - 2];
  const current = segments[segments.length - 1];
  const hidden = segments.slice(1, segments.length - 2);

  return [first, { kind: 'ellipsis', hidden }, parent, current];
}

export function isEllipsis(piece: BreadcrumbPiece): piece is EllipsisPiece {
  return piece.kind === 'ellipsis';
}
