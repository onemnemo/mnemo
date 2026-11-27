import { navigate } from '@/app/router';
import type { NoteSummaryDto } from '@/api/types';
import type { IconName } from '@/components/icon/icon-registry';
import { useT } from '@/i18n/useT';
import { useUndoDelete } from '@/trash/undo';

import { readNoteSummary, useDeleteNote, useDuplicateNote, useUpdateNoteMetadata } from './api';
import { metadataUpdateOf } from './note-metadata';
import { useNoteTransfer } from './transfer/store';

export interface NoteVerb {
  readonly label: string;
  readonly icon: IconName;
  readonly run: () => void;
}

export interface NoteVerbs {
  readonly favourite: NoteVerb;
  readonly duplicate: NoteVerb;
  readonly export: NoteVerb;
  readonly remove: NoteVerb;
}

interface NoteVerbsArgs {
  id: string;
  title: string;
  favourite: boolean;
  /** The summary when the caller already holds it, so a favourite toggle skips the cache read. */
  note?: NoteSummaryDto;
  /** Runs before the delete request, so a page can leave the note first. */
  beforeDelete?: () => void;
  /** Runs when the delete request failed and the note is still there. */
  deleteFailed?: () => void;
}

/**
 * The note verbs the page menu and the tree's right-click menu share: label, icon and action
 * for each, so the two menus cannot drift. Each menu renders them with its own item component.
 */
export function useNoteVerbs({ id, title, favourite, note, beforeDelete, deleteFailed }: NoteVerbsArgs): NoteVerbs {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const undo = useUndoDelete();
  const updateNote = useUpdateNoteMetadata();
  const deleteNote = useDeleteNote();
  const duplicateNote = useDuplicateNote();
  const openTransfer = useNoteTransfer((state) => state.open);

  const toggleFavourite = async () => {
    const summary = note ?? (await readNoteSummary(id));
    if (summary) await updateNote.mutateAsync(metadataUpdateOf(summary, { isFavorite: !favourite }));
  };

  const duplicate = async () => {
    const copy = await duplicateNote.mutateAsync({ id, title: nt('DuplicateNoteTitleFormat', { 0: title }) });
    navigate('notes', copy.id);
  };

  const remove = async () => {
    beforeDelete?.();
    let action: Awaited<ReturnType<typeof deleteNote.mutateAsync>>;
    try {
      action = await deleteNote.mutateAsync(id);
    } catch {
      // The mutation reports the failure.
      deleteFailed?.();
      return;
    }
    undo(action);
  };

  return {
    favourite: {
      label: favourite ? nt('Unfavourite') : nt('Favourite'),
      icon: favourite ? 'common/star-filled' : 'common/star',
      run: () => void toggleFavourite(),
    },
    duplicate: { label: nt('Duplicate'), icon: 'common/copy', run: () => void duplicate() },
    export: {
      label: nt('Export'),
      icon: 'common/upload',
      run: () => openTransfer({ direction: 'export', scope: { label: title, noteIds: [id] } }),
    },
    remove: { label: nt('DeleteNote'), icon: 'common/trash', run: () => void remove() },
  };
}
