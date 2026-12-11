import { useCallback, useEffect, useMemo } from 'react';

import type { NoteSummaryDto } from '@/api/types';
import { navigate } from '@/app/router';
import { useT } from '@/i18n/useT';
import { isEditableTarget, isMac } from '@/keybinds/chord';
import { isModalOpen } from '@/lib/modal';
import { isNativeKeyRefusal } from '@/lib/native-keys';
import { useNewPage } from '@/components/shell/useNewPage';
import { useLibraryData } from '@/library/api';
import { usePublishTrail } from '@/nav/trail';
import { usePaletteStore } from '@/stores/palette';

import { useNoteQuery, useNotesQuery } from '../api';
import { NotesOverview } from '../overview/NotesOverview';
import { NotePdfExportOverlay } from '../pdf/NotePdfExportOverlay';
import { NotePane } from './NotePane';
import { notesTrailCrumbs } from './trail';

const NO_NOTES: readonly NoteSummaryDto[] = [];

export function NotesWorkspace({ noteId }: { noteId?: string }) {
  const t = useT();
  const nt = (key: string) => t('Notes', key);

  const notesQuery = useNotesQuery();
  const { folders } = useLibraryData();

  const notes = notesQuery.data ?? NO_NOTES;

  const rootLabel = nt('Title');
  const untitled = nt('Untitled');
  const trail = useMemo(
    () => notesTrailCrumbs({ noteId, notes, folders, rootLabel, untitled }),
    [noteId, notes, folders, rootLabel, untitled],
  );
  usePublishTrail(trail);

  // Only a 404 counts as gone so other errors keep the pane's retry.
  const openNote = useNoteQuery(noteId);
  const noteGone = Boolean(noteId) && openNote.error?.status === 404;

  useEffect(() => {
    if (noteGone) navigate('notes', { replace: true });
  }, [noteGone]);

  const newNote = useNewPage();

  const focusSearch = useCallback(() => usePaletteStore.getState().setOpen(true), []);

  // A native key refusal such as print is handled even when another handler answered.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.defaultPrevented && !isNativeKeyRefusal(event)) return;
      if (isEditableTarget(event.target)) return;
      const primary = isMac ? event.metaKey : event.ctrlKey;
      if (!primary || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if ((key !== 'n' && key !== 'p') || isModalOpen()) return;
      if (key === 'n') {
        event.preventDefault();
        void newNote();
      } else if (key === 'p') {
        event.preventDefault();
        focusSearch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newNote, focusSearch]);

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col">
        {noteId && !noteGone ? (
          <div className="min-h-0 flex-1">
            <NotePane noteId={noteId} />
          </div>
        ) : (
          <NotesOverview />
        )}
      </div>

      <NotePdfExportOverlay />
    </div>
  );
}
