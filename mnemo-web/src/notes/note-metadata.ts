import type { NoteSummaryDto, UpdateNoteMetadataDto } from '@/api/types';

// The endpoint replaces the whole record so a partial body would blank the rest.
export function metadataUpdateOf(
  note: NoteSummaryDto,
  patch: Partial<
    Pick<
      NoteSummaryDto,
      'title' | 'folderId' | 'parentNoteId' | 'order' | 'isFavorite' | 'emoji' | 'cover' | 'coverCrop'
    >
  >,
): UpdateNoteMetadataDto & { id: string } {
  const next = { ...note, ...patch };
  return {
    id: note.id,
    title: next.title,
    folderId: next.folderId,
    parentNoteId: next.parentNoteId,
    order: next.order,
    isFavorite: next.isFavorite,
    // Older notes lack these fields so they are sent as null.
    emoji: next.emoji ?? null,
    cover: next.cover ?? null,
    coverCrop: next.coverCrop ?? null,
  };
}
