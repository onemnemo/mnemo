// The stored version moves only on an applied commit and appended repairs do not move rev.

import type { Node as PMNode } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';

import { createHeadlessHandle, type AppliedChange, type EditorHandle } from './handle';
import { createCommandQueue } from './queue';

export type SaveState =
  | 'loading'
  | 'loaded'
  | 'dirty'
  | 'saving'
  | 'saved'
  | 'retrying'
  | 'save_failed'
  | 'version_conflict'
  | 'recovered'
  | 'invalid_document';

// Reading the document can finish a chunked mount's load so status reads should avoid it.
export interface NoteStatus {
  readonly noteId: string;
  readonly sid: string;
  readonly ver: number;
  readonly rev: number;
  readonly saveState: SaveState;
  readonly dirty: boolean;
}

// A caller gets both in one value so it never commits one document under another's version.
export interface NoteSnapshot extends NoteStatus {
  readonly doc: PMNode;
}

export interface DispatchResult {
  readonly rev: number;
  readonly changed: boolean;
}

// A command already holds the queue so nothing here queues again. This keeps re-entrant deadlock out of reach.
export interface AuthorityAccess {
  readonly state: EditorState;
  snapshot(): NoteSnapshot;
  apply(tr: Transaction): DispatchResult;
}

// AlreadyApplied maps to applied so a lost response is not reported as a conflict.
export type CommitOutcome =
  | { readonly status: 'applied'; readonly ver: number }
  | { readonly status: 'conflict'; readonly ver: number }
  | { readonly status: 'failed'; readonly error: unknown };

export type SaveResult =
  | { readonly status: 'skipped' }
  | { readonly status: 'saved'; readonly ver: number; readonly stillDirty: boolean }
  | { readonly status: 'conflict'; readonly ver: number }
  | { readonly status: 'failed'; readonly error: unknown };

export type Persist = (snapshot: NoteSnapshot) => Promise<CommitOutcome>;

export interface NoteAuthority {
  readonly noteId: string;
  snapshot(): NoteSnapshot;
  status(): NoteStatus;
  dispatch(tr: Transaction): Promise<DispatchResult>;
  // Only the editor view calls this because deferring updateState even by a microtask leaves the state behind the DOM and the next observer flush drops or duplicates typed text.
  dispatchLocal(tr: Transaction): DispatchResult;
  run<T>(command: (access: AuthorityAccess) => T | Promise<T>): Promise<T>;
  save(persist: Persist): Promise<SaveResult>;
  subscribe(listener: (snapshot: NoteSnapshot) => void): () => void;
  drain(): Promise<void>;
  destroy(): void;
}

export interface AuthorityOptions {
  readonly noteId: string;
  readonly sid: string;
  readonly ver: number;
  readonly state: EditorState;
  readonly handle?: EditorHandle;
}

export function createNoteAuthority(options: AuthorityOptions): NoteAuthority {
  const { noteId, sid } = options;
  const handle = options.handle ?? createHeadlessHandle(options.state);
  const queue = createCommandQueue();
  const listeners = new Set<(snapshot: NoteSnapshot) => void>();

  let ver = options.ver;
  let rev = 0;
  let savedRev = 0;
  let saveState: SaveState = 'loaded';
  let destroyed = false;

  function status(): NoteStatus {
    return { noteId, sid, ver, rev, saveState, dirty: rev > savedRev };
  }

  function snapshot(): NoteSnapshot {
    return { noteId, sid, doc: handle.state.doc, ver, rev, saveState, dirty: rev > savedRev };
  }

  function notify(): void {
    const current = snapshot();
    // Iterated live so a listener removed mid-notification is not called.
    for (const listener of listeners) listener(current);
  }

  function assertAlive(): void {
    if (destroyed) throw new Error(`Note authority for ${noteId} has been destroyed.`);
  }

  function countChange(): void {
    rev += 1;
    // version_conflict stays until the user reloads or keeps their text, because autosave has stopped.
    if (saveState !== 'saving' && saveState !== 'version_conflict') saveState = 'dirty';
    notify();
  }

  function apply(tr: Transaction): DispatchResult {
    let applied: AppliedChange;
    try {
      applied = handle.apply(tr);
    } catch (error) {
      // The editor's plugins run after the document has changed, so the edit can stand although one of them failed.
      if (handle.state.doc !== tr.before) countChange();
      throw error;
    }
    const changed = applied.transactions.some((each) => each.docChanged);
    if (changed) countChange();
    return { rev, changed };
  }

  const access: AuthorityAccess = {
    get state() {
      return handle.state;
    },
    snapshot,
    apply,
  };

  return {
    noteId,
    snapshot,
    status,

    // Async so a call on a destroyed authority rejects rather than throwing synchronously.
    async dispatch(tr: Transaction): Promise<DispatchResult> {
      assertAlive();
      return queue.run(() => apply(tr));
    },

    dispatchLocal(tr: Transaction): DispatchResult {
      assertAlive();
      return apply(tr);
    },

    async run<T>(command: (access: AuthorityAccess) => T | Promise<T>): Promise<T> {
      assertAlive();
      return queue.run(() => command(access));
    },

    // Edits can arrive during the round trip. The result is compared with the revision that was sent.
    async save(persist: Persist): Promise<SaveResult> {
      assertAlive();

      const started = await queue.run(() => {
        if (saveState === 'saving') return null;
        if (rev <= savedRev) return null;
        saveState = 'saving';
        notify();
        return { snapshot: snapshot(), rev };
      });

      if (!started) return { status: 'skipped' };

      let outcome: CommitOutcome;
      try {
        outcome = await persist(started.snapshot);
      } catch (error) {
        outcome = { status: 'failed', error };
      }

      return queue.run((): SaveResult => {
        if (outcome.status === 'failed') {
          saveState = 'save_failed';
          notify();
          return { status: 'failed', error: outcome.error };
        }

        if (outcome.status === 'conflict') {
          ver = outcome.ver;
          saveState = 'version_conflict';
          notify();
          return { status: 'conflict', ver };
        }

        ver = outcome.ver;
        // The saving check stops two saves overlapping so this only moves forward.
        savedRev = started.rev;
        const stillDirty = rev > savedRev;
        saveState = stillDirty ? 'dirty' : 'saved';
        notify();
        return { status: 'saved', ver, stillDirty };
      });
    },

    subscribe(listener: (snapshot: NoteSnapshot) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    drain(): Promise<void> {
      return queue.drain();
    },

    destroy(): void {
      destroyed = true;
      // Listeners are usually closures over components so clearing them lets opened notes be freed.
      listeners.clear();
      handle.destroy();
    },
  };
}
