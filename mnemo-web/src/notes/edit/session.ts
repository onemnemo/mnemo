/**
 * One editing session, with the view, the authority that owns the document and the autosave. Unsaved text is
 * saved before the view is destroyed. The view dispatches through the authority only once both exist.
 */

import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { getSettingValue, useSettingsStore } from '@/settings/store';
import {
  createNoteAuthority,
  type NoteAuthority,
  type NoteSnapshot,
  type Persist,
  type SaveResult,
} from '../authority/authority';
import type { BlockRegistry } from '../editor/registry/build';
import type { EditorServices } from '../editor/registry/types';
import { attachHeightCache, type HeightCache } from '../editor/heights/controller';
import { heightCacheEnabled } from '../editor/heights/profile';
import { liveStateOf } from '../editor/windowing/live-plugin';
import { mountEditor } from '../editor/view/mount';
import { focusNoteOnOpen } from '../editor/view/open-focus';
import { startAutosave, type AutosaveOptions } from '../save/autosave';

export interface NoteSessionOptions {
  /** The element the editor attaches to. */
  readonly mount: HTMLElement;
  readonly noteId: string;
  readonly sid: string;
  /** The stored version these blocks were loaded at. */
  readonly ver: number;
  readonly state: EditorState;
  readonly registry: BlockRegistry;
  readonly persist: Persist;
  readonly services?: Partial<EditorServices>;
  /** Whether the note takes the keyboard when it opens. On unless set to false. */
  readonly focusOnOpen?: boolean;
  /** Replaces the default timing of the autosave. */
  readonly autosave?: Omit<AutosaveOptions, 'authority' | 'persist'>;
}

export interface NoteSession {
  readonly authority: NoteAuthority;
  readonly view: EditorView;
  subscribe(listener: (snapshot: NoteSnapshot) => void): () => void;
  /** Saves now and waits for it. The session stays open because the user may still cancel the window close. */
  flush(): Promise<SaveResult>;
  /** Saves this text as the newest version over whatever another writer stored. */
  keepMine(): Promise<SaveResult>;
  /** Saves now and releases everything. Later calls return the first result. */
  close(): Promise<SaveResult>;
}

export function createNoteSession(options: NoteSessionOptions): NoteSession {
  const mounted = mountEditor({
    mount: options.mount,
    state: options.state,
    registry: options.registry,
    services: options.services,
    editable: true,
    reserveHeights: true,
    inNoteScroller: true,
  });

  const authority = createNoteAuthority({
    noteId: options.noteId,
    sid: options.sid,
    ver: options.ver,
    state: options.state,
    handle: mounted.handle,
  });

  mounted.view.setProps({
    dispatchTransaction: (tr) => {
      // Runs outside the authority's queue. The browser has already changed the DOM and the view must update at
      // once.
      authority.dispatchLocal(tr);
    },
  });

  let heights: HeightCache | null = null;
  const windowing = liveStateOf(options.state)?.ctx ?? null;
  if (heightCacheEnabled(windowing !== null)) {
    heights = attachHeightCache({
      view: mounted.view,
      noteId: options.noteId,
      registry: options.registry,
      expectedBlocks: options.state.doc.childCount,
      windowing,
    });
  }
  const unsubscribeHeights = heights ? authority.subscribe(() => heights.docChanged()) : null;

  const autosave = startAutosave({
    authority,
    persist: options.persist,
    enabled: () => getSettingValue('Editor.AutoSave', true),
    ...options.autosave,
    onResult: (result) => {
      if (result.status === 'saved') heights?.noteSaved();
      options.autosave?.onResult?.(result);
    },
  });

  const unsubscribeSetting = useSettingsStore.subscribe((next, prev) => {
    if (options.autosave?.enabled !== undefined) return;
    if (next.values['Editor.AutoSave'] !== prev.values['Editor.AutoSave']) autosave.refresh();
  });

  let closing: Promise<SaveResult> | null = null;

  // Skipped while blocks are still loading in chunks. Focus would load the rest of them at once.
  let focusFrame = 0;
  let focusTimer: ReturnType<typeof setTimeout> | undefined;
  if (!mounted.chunked && options.focusOnOpen !== false) {
    const focusLater = () => {
      focusTimer = setTimeout(() => focusNoteOnOpen(mounted.view), 0);
    };
    // Runs after the first paint. Focusing forces a layout that would delay the first frame.
    if (typeof requestAnimationFrame === 'function') focusFrame = requestAnimationFrame(focusLater);
    else focusLater();
  }

  return {
    authority,
    view: mounted.view,
    subscribe: (listener) => authority.subscribe(listener),

    flush(): Promise<SaveResult> {
      // A close in progress already makes the last write.
      return closing ?? autosave.flush();
    },

    async keepMine(): Promise<SaveResult> {
      // The note may have been written again since the conflict. The first write then reads that version and the
      // second is based on it.
      autosave.resume();
      const first = await autosave.flush();
      if (first.status !== 'conflict') return first;
      autosave.resume();
      return autosave.flush();
    },

    close(): Promise<SaveResult> {
      // A second call returns the first close. StrictMode causes one.
      closing ??= (() => {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(focusFrame);
        clearTimeout(focusTimer);
        // Keep the scheduler alive until the closing flush completes.
        unsubscribeSetting();
        const saved = autosave.flush();
        unsubscribeHeights?.();
        void heights?.flush();
        heights?.destroy();
        // The editor leaves the DOM now and does not wait for the save. A second session can mount on the
        // same element right after. The handle keeps the last document readable for the save in progress.
        mounted.destroy();
        // Runs after success and failure so no timer or subscription is left.
        const release = (): void => {
          autosave.destroy();
          authority.destroy();
        };
        return saved.then(
          (result) => {
            release();
            return result;
          },
          (error: unknown) => {
            release();
            throw error;
          },
        );
      })();
      return closing;
    },
  };
}
