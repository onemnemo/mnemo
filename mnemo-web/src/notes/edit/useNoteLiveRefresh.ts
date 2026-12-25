// Updates an open note after writes from elsewhere. Options are read through a ref so a render does not lose a notice.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { isMissing } from '@/api/client';
import { isOwnBurst, isOwnOrigin } from '@/events/origin';
import { onAppEvent } from '@/events/subscribers';
import {
  EventType,
  type AppEvent,
  type LibraryChangedEventData,
  type NoteChangedEventData,
} from '@/events/types';
import type { NoteStatus } from '../authority/authority';
import { fetchStoredNoteVersion, followListedNote, invalidateNote } from '../api';
import { decideNoteChange, stillIdle, type EditorActivity, type NoteChangeAction } from './note-change';

/** What the editor knows about the stored note beyond its own text. */
export type RemoteState = 'none' | 'newer' | 'deleted';

interface NoteLiveRefreshOptions {
  readonly noteId: string;
  readonly status: () => NoteStatus | null;
  /** Saves the note now. A version conflict is shown to the user. */
  readonly save: () => void;
  readonly activity: () => EditorActivity;
  /** Fetches the stored note into the query cache. Rejects when the read fails. */
  readonly refetch: () => Promise<unknown>;
  /** Rebuilds the editor on what was last fetched. */
  readonly remount: () => void;
  /** The last read of the note answered 404. */
  readonly gone: boolean;
  /** Leaves a note that is gone and has nothing unsaved. */
  readonly onGone: () => void;
}

export interface NoteLiveRefresh {
  readonly remote: RemoteState;
  /** Loads the newer stored version. Shows the conflict instead when there is unsaved text. */
  readonly showNewer: () => void;
  /** Clears the banner, for a note that is back in the library. */
  readonly clear: () => void;
}

export function useNoteLiveRefresh(options: NoteLiveRefreshOptions): NoteLiveRefresh {
  const client = useQueryClient();
  const latest = useRef(options);
  latest.current = options;
  const [remote, setRemoteState] = useState<RemoteState>('none');
  const remoteRef = useRef<RemoteState>('none');
  const reloading = useRef(false);

  const setRemote = useCallback((next: RemoteState) => {
    remoteRef.current = next;
    setRemoteState(next);
  }, []);

  const reloadWhenIdle = useCallback(async () => {
    if (reloading.current) return;
    reloading.current = true;
    try {
      const { status, activity, refetch, remount } = latest.current;
      const before = status();
      if (!before) return;
      await refetch();
      // The user may have typed during the fetch. The document is then not replaced.
      if (stillIdle(before, status(), activity())) remount();
      else setRemote('newer');
    } catch (error) {
      // After any other failure the next notice tries again.
      if (isMissing(error)) setRemote('deleted');
    } finally {
      reloading.current = false;
    }
  }, [setRemote]);

  const act = useCallback(
    (action: NoteChangeAction) => {
      const { noteId, save } = latest.current;
      switch (action) {
        case 'refresh-metadata':
          void invalidateNote(client, noteId);
          break;
        case 'reload':
          void reloadWhenIdle();
          break;
        case 'offer':
          setRemote('newer');
          break;
        case 'flag':
          save();
          break;
        case 'deleted':
          setRemote('deleted');
          break;
        case 'ignore':
          break;
      }
    },
    [client, reloadWhenIdle, setRemote],
  );

  const decide = useCallback(
    (kind: 'content' | 'metadata' | 'deleted', ver: number) => {
      const { noteId, status, activity } = latest.current;
      return decideNoteChange({ noteId, ver, kind }, status(), activity());
    },
    [],
  );

  // Reads the store again. A notice may have been missed or may have named no note.
  const recheck = useCallback(async () => {
    const { noteId } = latest.current;
    const ver = await fetchStoredNoteVersion(client, noteId).catch(() => undefined);
    if (ver === undefined) return;
    if (ver === null) {
      act('deleted');
      return;
    }
    if (remoteRef.current === 'deleted') setRemote('none');
    followListedNote(client, noteId);
    act(decide('content', ver));
  }, [client, act, decide, setRemote]);

  useEffect(() => {
    const { noteId } = options;
    const offNote = onAppEvent(EventType.NoteChanged, (event: AppEvent) => {
      const notice = event.data as NoteChangedEventData;
      if (notice.noteId !== noteId || isOwnOrigin(notice.origin)) return;
      act(decide(notice.kind, notice.ver));
    });
    const offLibrary = onAppEvent(EventType.LibraryChanged, (event: AppEvent) => {
      const notice = event.data as LibraryChangedEventData;
      // Trashing a folder elsewhere also trashes its notes. The notice for that names only the shared tree.
      if ((notice.scope === 'notes' || notice.scope === 'library') && !isOwnBurst(notice)) void recheck();
    });
    const offReconnect = onAppEvent(EventType.Reconnected, () => {
      void recheck();
    });
    return () => {
      offNote();
      offLibrary();
      offReconnect();
    };
  }, [options.noteId, act, decide, recheck]);

  // A note deleted in this window was saved first and its editor closes. A note deleted elsewhere already has the
  // banner.
  useEffect(() => {
    if (!options.gone || remoteRef.current === 'deleted') return;
    const { status, onGone } = latest.current;
    if (status()?.dirty) setRemote('deleted');
    else onGone();
  }, [options.gone, setRemote]);

  const showNewer = useCallback(() => {
    const { status, activity, save, refetch, remount } = latest.current;
    const before = status();
    if (!before) return;
    if (before.dirty) {
      save();
      return;
    }
    if (reloading.current) return;
    reloading.current = true;
    void refetch()
      .then(() => {
        const after = status();
        // Focus alone does not block the swap because the user chose it.
        if (stillIdle(before, after, { ...activity(), focused: false })) remount();
        // Text typed during the fetch is kept. Saving it shows the conflict.
        else if (after?.dirty) save();
      })
      .catch((error: unknown) => {
        if (isMissing(error)) setRemote('deleted');
      })
      .finally(() => {
        reloading.current = false;
      });
  }, [setRemote]);

  const clear = useCallback(() => setRemote('none'), [setRemote]);

  return { remote, showNewer, clear };
}
