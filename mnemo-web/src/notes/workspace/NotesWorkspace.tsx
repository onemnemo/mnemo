import { useCallback, useEffect, useMemo } from 'react';

import { navigate } from '@/app/router';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { useT } from '@/i18n/useT';
import { isEditableTarget, isMac } from '@/keybinds/chord';
import { isModalOpen } from '@/lib/modal';
import { isNativeKeyRefusal } from '@/lib/native-keys';
import { useLibraryData } from '@/library/api';
import { usePublishTrail } from '@/nav/trail';
import { usePaletteStore } from '@/stores/palette';

import { useCreateNote, useNoteQuery, useNotesQuery } from '../api';
import { NotePdfExportOverlay } from '../pdf/NotePdfExportOverlay';
import { NotePane } from './NotePane';
import { notesTrailCrumbs } from './trail';

/**
 * The notes workspace: the editor. Browsing lives in the shell's one sidebar and the open pages in
 * the title bar, so this surface is the same whether or not a note is open; `noteId` only decides
 * what fills the editor.
 */
export function NotesWorkspace({ noteId }: { noteId?: string }) {
  const t = useT();
  const nt = (key: string) => t('Notes', key);

  const notesQuery = useNotesQuery();
  const createNote = useCreateNote();
  const { folders } = useLibraryData();

  const notes = notesQuery.data ?? [];
  // Tracked separately from "no notes", because a failed read leaves the query settled with no
  // data and would otherwise paint as a library with nothing in it.
  const loadFailed = notesQuery.isError;
  const retryLoad = useCallback(() => void notesQuery.refetch(), [notesQuery]);

  // The note's place in the tree is published to the shared topbar breadcrumb,
  // the same slot every module fills, rather than a bar of its own over the editor.
  const trail = useMemo(
    () => notesTrailCrumbs({ noteId, notes, folders, rootLabel: nt('Title'), untitled: nt('Untitled') }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noteId, notes, folders],
  );
  usePublishTrail(trail);

  // Shares the cache entry the pane reads, so this costs no extra request. Only
  // a 404 counts as gone: a read that failed for any other reason keeps the
  // pane's retry, rather than treating a dropped connection as a deletion.
  const openNote = useNoteQuery(noteId);
  const noteGone = Boolean(noteId) && openNote.error?.status === 404;

  // A note that is gone sends this tab to the notes page, and the dead route leaves every tab's history.
  useEffect(() => {
    if (noteGone) navigate('notes', { replace: true });
  }, [noteGone]);

  const newNote = useCallback(async () => {
    const created = await createNote.mutateAsync({});
    if (created && typeof created === 'object' && 'id' in created) navigate('notes', String(created.id));
  }, [createNote]);

  const focusSearch = useCallback(() => usePaletteStore.getState().setOpen(true), []);

  // The workspace shortcuts, guarded the way the global keybind matcher guards its own: a
  // chord another handler has already answered, a dialog holding the keyboard, or a caret in
  // text is not this handler's to act on. The print chord is the exception to the first, it
  // arrives prevented by the guard that keeps the engine from opening its print dialog, and
  // that refusal leaves it unclaimed rather than answered.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.defaultPrevented && !isNativeKeyRefusal(event)) return;
      if (isModalOpen() || isEditableTarget(event.target)) return;
      const primary = isMac ? event.metaKey : event.ctrlKey;
      if (!primary || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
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
          <div className="relative flex h-full min-h-0 flex-col">
            <div className="flex flex-1 items-center justify-center">
              {loadFailed ? (
                // "Pick a note from the sidebar" is not advice that can be taken
                // when the sidebar could not be read, so the pane carries the
                // failure too rather than sending the user somewhere empty.
                <EmptyState
                  icon="common/triangle-alert"
                  title={nt('ListErrorTitle')}
                  description={nt('ListErrorDescription')}
                  action={
                    <Button size="sm" variant="outline" onClick={retryLoad}>
                      {nt('Retry')}
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon="common/file-text"
                  title={nt('NoNoteSelectedTitle')}
                  description={nt('NoNoteSelectedDescription')}
                />
              )}
            </div>
          </div>
        )}
      </div>

      <NotePdfExportOverlay />
    </div>
  );
}
