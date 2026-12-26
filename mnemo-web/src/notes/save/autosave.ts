/**
 * Saves after a quiet period, or when the oldest unsaved change has waited a set time. Failed saves retry
 * with backoff. A conflict stops autosave until the user reloads or keeps their text.
 */

import type { NoteAuthority, Persist, SaveResult } from '../authority/authority';

/** Injected so tests need no real delays. */
export interface Clock {
  schedule(fn: () => void, ms: number): () => void;
  /** Only differences are used. */
  now(): number;
}

export const systemClock: Clock = {
  schedule(fn, ms) {
    const handle = setTimeout(fn, ms);
    return () => {
      clearTimeout(handle);
    };
  },
  now: () => Date.now(),
};

export interface AutosaveOptions {
  readonly authority: NoteAuthority;
  readonly persist: Persist;
  readonly debounceMs?: number;
  readonly maxWaitMs?: number;
  /** Its length is the retry count. */
  readonly retryDelaysMs?: readonly number[];
  /** `flush` and `destroy` ignore it so closing still saves. */
  readonly enabled?: boolean | (() => boolean);
  readonly clock?: Clock;
  onResult?(result: SaveResult): void;
}

export interface Autosave {
  /** It does not retry. */
  flush(): Promise<SaveResult>;
  /** Recheck a changed autosave setting without requiring another edit. */
  refresh(): void;
  /** Lets saving run again after a version conflict when the user chooses to overwrite. */
  resume(): void;
  /** Does not save. Call flush first if that is wanted. */
  destroy(): void;
}

const defaultRetryDelaysMs = [1_000, 3_000, 10_000] as const;

export function startAutosave(options: AutosaveOptions): Autosave {
  const { authority, persist } = options;
  const debounceMs = options.debounceMs ?? 800;
  const maxWaitMs = options.maxWaitMs ?? 5_000;
  const retryDelaysMs = options.retryDelaysMs ?? defaultRetryDelaysMs;
  const clock = options.clock ?? systemClock;
  const enabled = options.enabled ?? true;
  const isEnabled = typeof enabled === 'function' ? enabled : () => enabled;

  let cancelTimer: (() => void) | null = null;
  let dirtySince: number | null = null;
  /** The save in flight. flush waits for it. */
  let current: Promise<SaveResult> | null = null;
  let failures = 0;
  /** The revision retries gave up on. A changed document resumes autosave. */
  let exhaustedAt: number | null = null;
  /** Set by a version conflict. Cleared by resume, when the user keeps their own text. */
  let conflicted = false;
  let destroyed = false;

  function cancel(): void {
    cancelTimer?.();
    cancelTimer = null;
  }

  function schedule(delayMs: number): void {
    cancel();
    cancelTimer = clock.schedule(() => {
      cancelTimer = null;
      // Read again here since the setting can change after a timer is armed. Guarding run would stop flush and destroy too.
      if (!isEnabled()) {
        dirtySince = null;
        return;
      }
      void run();
    }, Math.max(0, delayMs));
  }

  function consider(): void {
    if (destroyed || conflicted || current) return;

    // Read on each decision not captured so a replaced setting takes effect.
    if (!isEnabled()) {
      cancel();
      dirtySince = null;
      return;
    }

    // Uses status not snapshot since reading the document would force a chunked mount to finish loading.
    const status = authority.status();
    if (!status.dirty) {
      cancel();
      dirtySince = null;
      failures = 0;
      exhaustedAt = null;
      return;
    }

    if (exhaustedAt !== null) {
      if (status.rev === exhaustedAt) return;
      exhaustedAt = null;
      failures = 0;
    }

    dirtySince ??= clock.now();
    // Reset on every edit but never past the limit set by the first unsaved one.
    schedule(Math.min(debounceMs, dirtySince + maxWaitMs - clock.now()));
  }

  function run(): Promise<SaveResult> {
    if (destroyed) return Promise.resolve({ status: 'skipped' });
    const attempt = authority
      .save(persist)
      // The authority rejects only when destroyed under us which a pending timer can still reach.
      .catch((error: unknown): SaveResult => ({ status: 'failed', error }))
      .then((result) => {
        current = null;
        options.onResult?.(result);
        settle(result);
        return result;
      });
    current = attempt;
    return attempt;
  }

  function settle(result: SaveResult): void {
    if (destroyed) return;

    switch (result.status) {
      case 'conflict':
        conflicted = true;
        cancel();
        return;

      case 'failed': {
        const delay = retryDelaysMs[failures];
        failures += 1;
        if (delay === undefined) {
          exhaustedAt = authority.status().rev;
          cancel();
          return;
        }
        schedule(delay);
        return;
      }

      case 'saved':
      case 'skipped':
        failures = 0;
        exhaustedAt = null;
        // The dirty time is reset so edits made during the save get a new quiet period.
        dirtySince = null;
        consider();
    }
  }

  const unsubscribe = authority.subscribe(() => {
    consider();
  });
  consider();

  return {
    refresh: consider,
    async flush(): Promise<SaveResult> {
      cancel();
      // A save in flight holds the chance to write what it snapshotted so wait for it then write what it missed.
      if (current) {
        await current;
        // Another caller may already be saving the edits that arrived during the first write.
        if (current) return current;
      }
      // A failed save may have queued a retry while we waited.
      cancel();
      if (destroyed) return { status: 'skipped' };
      // Returns conflict instead of overwriting unseen server changes so exits can tell it from an empty flush.
      if (conflicted) return { status: 'conflict', ver: authority.status().ver };
      if (!authority.status().dirty) return { status: 'skipped' };
      return run();
    },

    resume(): void {
      conflicted = false;
    },

    destroy(): void {
      destroyed = true;
      cancel();
      unsubscribe();
    },
  };
}
