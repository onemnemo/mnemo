import { navigate } from '@/app/router';
import type { NoteSummaryDto } from '@/api/types';
import type { IconName } from '@/components/icon/icon-registry';
import { useRowVerbs } from '@/databases/use-row-verbs';
import { useT } from '@/i18n/useT';
import { toast } from '@/stores/toast';
import { useUndoDelete } from '@/trash/undo';

import { readCachedNoteDatabase, useDeleteNote, useDuplicateNote, useUpdateNoteMetadata } from './api';
import { saveOpenNote } from './save/open-note';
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
  note?: NoteSummaryDto;
  beforeDelete?: () => void;
  deleteFailed?: () => void;
}

export function useNoteVerbs({ id, title, favourite, note, beforeDelete, deleteFailed }: NoteVerbsArgs): NoteVerbs {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const undo = useUndoDelete();
  const updateNote = useUpdateNoteMetadata();
  const deleteNote = useDeleteNote();
  const duplicateNote = useDuplicateNote();
  const rowVerbs = useRowVerbs();
  const openTransfer = useNoteTransfer((state) => state.open);

  const toggleFavourite = () => void updateNote.mutateAsync({ id, isFavorite: !favourite });

  // A database row is copied and deleted through its database. The database's undo restores it.
  const rowDatabase = () => (note ? note.databaseId : readCachedNoteDatabase(id));

  // The host reads the stored note. Text that could not be saved would be missing from a copy and lost with a deleted page.
  const savedFirst = async (): Promise<boolean> => {
    if (await saveOpenNote(id)) return true;
    toast.warning(nt('SaveLostTitle', { 0: title }));
    return false;
  };

  const duplicate = async () => {
    if (!(await savedFirst())) return;
    const databaseId = rowDatabase();
    if (databaseId) {
      const row = await rowVerbs.duplicate(databaseId, id);
      if (row) navigate('notes', row.noteId);
      return;
    }
    const copy = await duplicateNote.mutateAsync({ id, title: nt('DuplicateNoteTitleFormat', { 0: title }) }).catch(() => null);
    if (copy) navigate('notes', copy.id);
  };

  const remove = async () => {
    if (!(await savedFirst())) return;
    const databaseId = rowDatabase();
    beforeDelete?.();
    if (databaseId) {
      if (!(await rowVerbs.trash(databaseId, [id]))) deleteFailed?.();
      return;
    }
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
      run: toggleFavourite,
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
