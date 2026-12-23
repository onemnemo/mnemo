/**
 * One editing session: the mounted view, the authority that owns its document,
 * and the autosave that writes it.
 *
 * These three have to be assembled together because they refer to each other in
 * a ring, the authority drives the view through its handle, and the view's
 * dispatch goes back through the authority, and because they have to be torn
 * down in one order: save what is unsaved, *then* destroy the thing holding it.
 * Left to callers, both would be got right most of the time.
 *
 * The ring is closed after construction rather than during it. `mountEditor`
 * builds the view, the view yields the handle, the handle completes the
 * authority, and only then is the view told to dispatch through it. Anything a
 * plugin dispatches while the view is still being constructed therefore applies
 * directly, which is correct: the document is still the one it was loaded with,
 * and there is no revision to count for a change it was born with.
 */

import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { getSettingValue } from '@/settings/store';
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
  /** Timing overrides; the defaults are the ones the scheduler documents. */
  readonly autosave?: Omit<AutosaveOptions, 'authority' | 'persist'>;
}

export interface NoteSession {
  readonly authority: NoteAuthority;
  readonly view: EditorView;
  subscribe(listener: (snapshot: NoteSnapshot) => void): () => void;
  /**
   * Saves now and waits for it, keeping the session open.
   *
   * For the exits that are not this session's own: the window closing, where
   * the note stays on screen and may still be typed into if the close is
   * abandoned. {@link close} is for the exits that are.
   */
  flush(): Promise<SaveResult>;
  /** Saves this text as the newest version, on top of whatever another writer stored. */
  keepMine(): Promise<SaveResult>;
  /** Saves now, waits for it, and releases everything. Idempotent. */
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
      // Synchronously, and deliberately outside the authority's queue, see
      // `dispatchLocal`. A deferred `updateState` desynchronizes the view from
      // the DOM the browser has already changed.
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

  let closing: Promise<SaveResult> | null = null;

  // Last, with the ring closed, so the caret arrives as an ordinary dispatch
  // the plugins and the authority both see. Skipped while blocks are still
  // streaming in: focus is one of the three events that finish that load in a
  // single synchronous call, and a note big enough to chunk is exactly the one
  // whose reader must not wait for it before seeing anything.
  let focusFrame = 0;
  let focusTimer: ReturnType<typeof setTimeout> | undefined;
  if (!mounted.chunked && options.focusOnOpen !== false) {
    const focusLater = () => {
      focusTimer = setTimeout(() => focusNoteOnOpen(mounted.view), 0);
    };
    // After the first paint, since focusing forces a layout the first frame would otherwise wait for.
    if (typeof requestAnimationFrame === 'function') focusFrame = requestAnimationFrame(focusLater);
    else focusLater();
  }

  return {
    authority,
    view: mounted.view,
    subscribe: (listener) => authority.subscribe(listener),

    flush(): Promise<SaveResult> {
      // A close already under way owns the last write; joining it reports what
      // that one did rather than racing it with a second.
      return closing ?? autosave.flush();
    },

    async keepMine(): Promise<SaveResult> {
      // The note may have been written again since the conflict. The first write then learns that version and the second is based on it.
      autosave.resume();
      const first = await autosave.flush();
      if (first.status !== 'conflict') return first;
      autosave.resume();
      return autosave.flush();
    },

    close(): Promise<SaveResult> {
      // A second call joins the first rather than starting a save against an
      // authority the first one is about to destroy. React's StrictMode makes
      // that a real sequence, not a hypothetical one.
      closing ??= (() => {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(focusFrame);
        clearTimeout(focusTimer);
        // Keep the scheduler alive until the closing flush completes.
        const saved = autosave.flush();
        unsubscribeHeights?.();
        void heights?.flush();
        heights?.destroy();
        // The editor leaves the DOM now, not when the network answers. Teardown
        // that waits leaves a live view behind across a note switch, and
        // StrictMode's remount turns that into two views on one mount point.
        // The handle keeps the last document readable so the save in flight can
        // still commit it.
        mounted.destroy();
        // Release after both success and failure so no timer or subscription remains attached to
        // the closed note.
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
