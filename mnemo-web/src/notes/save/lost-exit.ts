import { apiSend, jsonBody } from '@/api/client';
import { shutdownTimeLeftMs } from '@/app/shutdown';
import { useI18nStore } from '@/i18n/store';
import { createTranslate } from '@/i18n/translate';
import { toast } from '@/stores/toast';
import type { SaveResult } from '../authority/authority';
import { readCachedNoteTitle } from '../api';

export type LostSaveTrigger = 'close' | 'shutdown';

export type LostSaveVerdict = 'failed' | 'conflict' | 'incomplete';

// The window waits 10 seconds for all of this (see app/shutdown.ts). The second save gets at most 3 of them and
// the report at most 2. The margins leave time to send the report and to answer the host.
export const EXIT_RETRY_WAIT_MS = 3_000;

export const EXIT_REPORT_MARGIN_MS = 500;

export const EXIT_REPORT_WAIT_MS = 2_000;

export const EXIT_READY_MARGIN_MS = 200;

export function exitRetryWaitMs(): number {
  return Math.max(0, Math.min(EXIT_RETRY_WAIT_MS, shutdownTimeLeftMs() - EXIT_REPORT_MARGIN_MS));
}

export function lostSaveVerdict(result: SaveResult): LostSaveVerdict | null {
  if (result.status === 'failed') return 'failed';
  if (result.status === 'conflict') return 'conflict';
  if (result.status === 'saved' && result.stillDirty) return 'incomplete';
  return null;
}

export async function flushForExit(
  flush: () => Promise<SaveResult>,
  waitMs: () => number = exitRetryWaitMs,
): Promise<SaveResult> {
  const first = await flush();
  if (first.status !== 'saved' || !first.stillDirty) return first;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<SaveResult>((resolve) => {
    timer = setTimeout(() => resolve(first), waitMs());
  });
  try {
    return await Promise.race([flush().catch(() => first), expiry]);
  } finally {
    clearTimeout(timer);
  }
}

const DESCRIPTIONS: Readonly<Record<LostSaveVerdict, string>> = {
  failed: 'SaveLostFailedDescription',
  conflict: 'SaveLostConflictDescription',
  incomplete: 'SaveLostIncompleteDescription',
};

/** Stops a result shared by a flush and the close it joins from being reported twice. */
const reported = new WeakSet<SaveResult>();

/** Neither step may throw into caller cleanup. */
export async function reportLostSave(
  noteId: string,
  result: SaveResult,
  trigger: LostSaveTrigger,
): Promise<void> {
  const verdict = lostSaveVerdict(result);
  if (!verdict || reported.has(result)) return;
  reported.add(result);

  try {
    const t = createTranslate(useI18nStore.getState().bundle);
    const title = readCachedNoteTitle(noteId)?.trim() || t('Notes', 'Untitled');
    toast.warning(t('Notes', verdict === 'incomplete' ? 'SaveLostIncompleteTitle' : 'SaveLostTitle', { 0: title }), {
      description: t('Notes', DESCRIPTIONS[verdict]),
      durationMs: 0,
    });
  } catch {
    // A toast failure must not stop the host report.
  }

  const abort = new AbortController();
  const waitMs = Math.max(0, Math.min(EXIT_REPORT_WAIT_MS, shutdownTimeLeftMs() - EXIT_READY_MARGIN_MS));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort();
      reject(new Error(`no answer within ${String(waitMs)}ms`));
    }, waitMs);
  });
  try {
    await Promise.race([
      apiSend('/app/save-lost', {
        // Only the identifier is sent because titles may hold private content.
        ...jsonBody({ noteId, verdict, trigger }),
        signal: abort.signal,
      }),
      expiry,
    ]);
  } catch (error) {
    console.error('[notes] could not tell the host about a lost save', error);
  } finally {
    clearTimeout(timer);
  }
}
