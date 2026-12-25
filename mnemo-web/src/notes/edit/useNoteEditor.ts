import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { EditorState } from 'prosemirror-state';

import { describeError } from '@/api/error-copy';
import { useT } from '@/i18n/useT';
import { useSettingValue } from '@/settings/store';
import { toast } from '@/stores/toast';

import { useNoteChangeCommitter, useNoteContentCommitter } from '../api';
import type { DocumentMapper } from '../editor/mapper/document';
import { createMarkdownSerializer } from '../editor/mapper/serialize-markdown';
import type { BlockRegistry } from '../editor/registry/build';
import type { EditorServices } from '../editor/registry/types';
import { editorSchema } from '../editor/schema';
import { createPortalRegistry } from '../editor/view/portal-registry';
import { createPersist } from '../save/persist';
import { useSaveShortcut } from '../save/useSaveShortcut';
import type { NotePlace } from './note-places';
import { restoreDeletedNote } from './restore-deleted-note';
import { useNoteLiveRefresh } from './useNoteLiveRefresh';
import { useNoteSession } from './useNoteSession';
import { useReadOnly } from './useReadOnly';
import { useReloadAfterImport } from './useReloadAfterImport';

/** What an editor is opened with and how it reads the stored note again. */
export interface NoteEditorSource {
  noteId: string;
  sid: string;
  ver: number;
  state: EditorState;
  registry: BlockRegistry;
  mapper: DocumentMapper;
  services?: Partial<EditorServices>;
  onRefetch: () => Promise<unknown>;
  onRemount: () => void;
  gone: boolean;
  onGone: () => void;
}

interface NoteEditorPlace {
  place?: NotePlace;
  focusOnOpen?: boolean;
  /** The element the note scrolls in. */
  scroller: () => HTMLElement | null;
  /** Whether the user is typing in a field beside the text that a rebuild would remove. */
  fieldFocused?: () => boolean;
}

/** The editing, saving and restoring that a note's page and its editor in the side peek share. */
export function useNoteEditor(
  { noteId, sid, ver, state, registry, mapper, services, onRefetch, onRemount, gone, onGone }: NoteEditorSource,
  { place, focusOnOpen, scroller, fieldFocused }: NoteEditorPlace,
) {
  const t = useT();
  const client = useQueryClient();
  const commit = useNoteContentCommitter();
  const commitChange = useNoteChangeCommitter();
  const persist = useMemo(
    () => createPersist({ fromDoc: mapper.fromDoc, commit, commitChange, opened: { doc: state.doc, ver } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noteId],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const portals = useMemo(() => createPortalRegistry({ lazyRoot: scroller }), []);
  const viewServices = { ...services, portals };

  const { ref, saveState, view, save, status, subscribe, keepMine } = useNoteSession({
    noteId,
    sid,
    ver,
    state,
    registry,
    persist,
    services: viewServices,
    place,
    focusOnOpen,
  });
  const live = useNoteLiveRefresh({
    noteId,
    status,
    save,
    activity: () => ({
      focused: (view?.hasFocus() ?? false) || (fieldFocused?.() ?? false),
      composing: view?.composing ?? false,
    }),
    refetch: onRefetch,
    remount: onRemount,
    gone,
    onGone,
  });
  const deleted = live.remote === 'deleted';

  // A note deleted elsewhere can no longer be saved. It becomes read only.
  useReadOnly(view, deleted);
  useReloadAfterImport({ noteId, status, onRemount });
  useSaveShortcut(save);
  // Read as a subscription so turning autosave on or off applies to an unsaved edit at once.
  const autosave = useSettingValue('Editor.AutoSave', true);

  const keepMineOnScreen = () =>
    void keepMine().then((result) => {
      // The text on screen is now the newest version. The offer of a newer one is out of date.
      if (result?.status === 'saved') live.clear();
    });

  const copyText = async () => {
    if (!view) return;
    const markdown = createMarkdownSerializer(registry, editorSchema().inline, { emptyParagraph: 'blank' });
    try {
      await navigator.clipboard.writeText(markdown.document(view.state.doc));
      toast.success(t('NotesEditor', 'CodeCopiedLabel'));
    } catch {
      toast.warning(t('Errors', 'RequestFailed'));
    }
  };

  const restore = async () => {
    try {
      if (!(await restoreDeletedNote(client, noteId))) {
        toast.warning(t('Notes', 'NoteRestoreMissing'));
        return;
      }
      // Unsaved text stays and saves normally now. A clean editor rebuilds on the restored note.
      if (status()?.dirty) {
        live.clear();
        save();
        return;
      }
      await onRefetch().then(onRemount, (error: unknown) => {
        live.clear();
        throw error;
      });
    } catch (error) {
      toast.warning(describeError(t, error) ?? t('Errors', 'RequestFailed'));
    }
  };

  return {
    ref,
    view,
    portals,
    viewServices,
    saveState,
    autosave,
    save,
    subscribe,
    remote: live.remote,
    deleted,
    showNewer: live.showNewer,
    keepMine: keepMineOnScreen,
    copyText: () => void copyText(),
    restore: () => void restore(),
  };
}
