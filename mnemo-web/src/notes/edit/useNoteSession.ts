// Other options are read from a ref at mount time so a re-render does not rebuild the editor.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { EditorView } from 'prosemirror-view';
import { onDirtyCheck, onShutdown } from '@/app/shutdown';
import { whenIdle } from '@/lib/idle';
import type { NoteStatus, SaveResult, SaveState } from '../authority/authority';
import { closeNoteAssetSession, openNoteAssetSession } from '../assets/api';
import { flushForExit, reportLostSave } from '../save/lost-exit';
import { registerOpenNote } from '../save/open-note';
import { holdNote, type NotePlace } from './note-places';
import { createNoteSession, type NoteSession, type NoteSessionOptions } from './session';

export type UseNoteSessionOptions = Omit<NoteSessionOptions, 'mount'> & {
  /** Where the editor is. The note counts as open there until its last save is done. */
  readonly place?: NotePlace;
};

export interface UseNoteSessionResult {
  readonly ref: RefObject<HTMLDivElement | null>;
  readonly saveState: SaveState;
  readonly view: EditorView | null;
  readonly save: () => void;
  /** The session's bookkeeping without its document, or null before mount and after teardown. */
  readonly status: () => NoteStatus | null;
  /** Calls back after each change to the open note. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Saves the text on screen over the stored version. Null when no session is open or it closed during the save. */
  readonly keepMine: () => Promise<SaveResult | null>;
}

export function useNoteSession(options: UseNoteSessionOptions): UseNoteSessionResult {
  const ref = useRef<HTMLDivElement | null>(null);
  // Only the save state since a snapshot object is new on every keystroke.
  const [saveState, setSaveState] = useState<SaveState>('loading');
  // Cleared on teardown so chrome does not read a dead view.
  const [view, setView] = useState<EditorView | null>(null);

  const latest = useRef(options);
  latest.current = options;

  // A ref keeps `save` stable. A keyboard listener must not be reinstalled each render.
  const sessionRef = useRef<NoteSession | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const session = createNoteSession({ mount: element, ...latest.current });
    sessionRef.current = session;
    setView(session.view);
    // A doc-free read because a snapshot would finish a chunked load synchronously on open.
    setSaveState(session.authority.status().saveState);
    const unsubscribe = session.subscribe((snapshot) => {
      setSaveState(snapshot.saveState);
    });
    const unregisterSave = registerOpenNote(options.noteId, () => session.flush());
    const release = holdNote(latest.current.place ?? 'page', options.noteId);
    let closing: Promise<void> | undefined;
    const unregister = onShutdown(async () => {
      if (closing) return closing;
      const result = await flushForExit(() => session.flush());
      if (closing) return closing;
      await reportLostSave(options.noteId, result, 'shutdown');
    });
    // Reads dirtiness without materializing the remaining blocks of a chunked note.
    const unregisterDirty = onDirtyCheck(() => session.authority.status().dirty);

    // Undo can restore uploads that no saved note references. The asset sweep therefore waits until the note is
    // closed. A failed registration loses nothing because the sweep skips new uploads for a while.
    let assetSession: string | null = null;
    let closed = false;
    const registerAssetSession = () => {
      void openNoteAssetSession().then(
        (sessionId) => {
          if (closed) void closeNoteAssetSession(sessionId).catch(() => {});
          else assetSession = sessionId;
        },
        () => {},
      );
    };
    const cancelIdleStart = whenIdle(registerAssetSession, { timeoutMs: 1000, fallbackMs: 0 });

    return () => {
      unsubscribe();
      setView(null);
      // Cleared before close. A save during teardown then joins that close.
      if (sessionRef.current === session) sessionRef.current = null;
      closed = true;
      cancelIdleStart();
      // Shutdown can begin after navigation while a final edit is still queued behind a save.
      closing = session
        .close()
        // Until then a save asked for from outside joins the closing one.
        .finally(() => {
          unregisterSave();
          release();
        })
        .then(
          (result) => reportLostSave(options.noteId, result, 'close'),
          () => undefined,
        )
        .finally(() => {
          unregister();
          unregisterDirty();
        });
      // The asset sweep must see the final saved references.
      void closing
        .then(() => {
          if (assetSession) return closeNoteAssetSession(assetSession);
        })
        .catch(() => {});
    };
  }, [options.noteId]);

  // A rejection means the session was destroyed mid-write and the teardown path handles it.
  const save = useCallback(() => {
    void sessionRef.current?.flush().catch(() => undefined);
  }, []);

  const status = useCallback(() => sessionRef.current?.authority.status() ?? null, []);

  // Stable across renders. Each call goes to the session that is open at that time.
  const subscribe = useCallback(
    (listener: () => void): (() => void) => sessionRef.current?.subscribe(() => listener()) ?? (() => {}),
    [],
  );

  const keepMine = useCallback(async () => (await sessionRef.current?.keepMine().catch(() => null)) ?? null, []);

  return { ref, saveState, view, save, status, subscribe, keepMine };
}
