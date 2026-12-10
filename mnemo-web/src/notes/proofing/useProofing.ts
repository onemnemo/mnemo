/**
 * Takes the view and not the session because reading the handle state drains a chunked mount. A changed word list
 * is passed to the scheduler and it checks those segments again.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorView } from 'prosemirror-view';

import { useSettingValue } from '@/settings/store';
import type { BlockRegistry } from '../editor/registry/build';
import { scrollParentOf } from '../editor/windowing/scroll-parent';
import { installMenuTrigger } from './menu-trigger';
import { createProofingActions, type ProofingActions } from './proofing-actions';
import { dispatchProofing, subscribeProofing } from './proofing-plugin';
import { createProofingScheduler, type ProofingSchedule, type ProofingScheduler } from './scheduler';
import {
  effectiveLanguages,
  proofingClient,
  readyLanguageKey,
  useInvalidateProofingWords,
  useProofingNoteIgnores,
  useProofingPersonalWords,
  useProofingStatus,
} from './status';
import { changedWords } from './words';
import { useBrokenLanguageToast } from './useBrokenLanguageToast';
import type { ProofingClient } from './client';

export interface UseProofingOptions {
  readonly view: EditorView | null;
  readonly registry: BlockRegistry;
  readonly noteId: string;
  /** Read-only views pass false and get nothing marks included. */
  readonly editable?: boolean;
  readonly client?: ProofingClient;
  readonly schedule?: ProofingSchedule;
}

export interface ProofingSurface {
  /** True while marks are live and the browser checker stands down. */
  readonly active: boolean;
  readonly paused: boolean;
  /** The note is meant to go unchecked by choice or because nothing is switched on. */
  readonly suppressed: boolean;
  /** Used as the lang of its container. Undefined until the host answers or when the note is checked in nothing. */
  readonly language?: string;
  /** The title is checked in these too. */
  readonly languages: readonly string[];
  readonly actions: ProofingActions | null;
  /** Drops the marks on a word resolved somewhere else such as the title. */
  readonly dropWord: (word: string) => void;
}

export function useProofing(options: UseProofingOptions): ProofingSurface {
  const { view, registry, noteId } = options;
  const editable = options.editable ?? true;
  const client = options.client ?? proofingClient;
  const invalidate = useInvalidateProofingWords(noteId);

  const { data: status } = useProofingStatus(noteId);
  useBrokenLanguageToast(status?.languages, effectiveLanguages(status));
  const enabled = useSettingValue('Proofing.Enabled', true);
  const readyKey = readyLanguageKey(status);
  const active = editable && enabled && readyKey !== '';
  // Never before the status arrives since an unanswered note would look like one with nothing switched on.
  const suppressed =
    status !== undefined && (status.note?.mode === 'off' || effectiveLanguages(status).length === 0);

  // A ref so the effect below does not re-run on each new status object.
  const invalidateRef = useRef(invalidate);
  invalidateRef.current = invalidate;

  const [actions, setActions] = useState<ProofingActions | null>(null);
  const [paused, setPaused] = useState(false);
  const schedulerRef = useRef<ProofingScheduler | null>(null);

  const schedule = options.schedule;
  // Keyed on the contents not the identity so a status poll does not rebuild the scheduler.
  const languages = useMemo(
    () => (readyKey === '' ? [] : readyKey.split(',').map((entry) => entry.slice(0, entry.lastIndexOf('@')))),
    [readyKey],
  );
  const languagesRef = useRef<readonly string[]>(languages);
  languagesRef.current = languages;

  useEffect(() => {
    if (!view || !active) return;

    const scheduler = createProofingScheduler({
      view,
      registry,
      noteId,
      languages,
      client,
      schedule,
      firstVisibleBlock: () => firstVisibleBlock(view),
    });
    schedulerRef.current = scheduler;
    const wiring = {
      view,
      client,
      noteId,
      languages: () => languagesRef.current,
      onWordResolved: () => invalidateRef.current(),
      onIssueResolved: (segmentId: string) => scheduler.forgetDrawn(segmentId),
    };
    setActions(createProofingActions(wiring));
    setPaused(false);

    const unsubscribe = subscribeProofing(view, (state, docChanged) => {
      setPaused(state.paused);
      if (docChanged) scheduler.noteEdit(state.droppedSegmentIds);
    });
    scheduler.start();

    return () => {
      unsubscribe();
      schedulerRef.current = null;
      scheduler.destroy();
      setActions(null);
      setPaused(false);
      if (!view.isDestroyed) dispatchProofing(view, { type: 'clear' });
    };
  }, [view, registry, noteId, languages, active, client, schedule]);

  // Only while marks are live so an unchecked note does not fetch word lists.
  const personal = useProofingPersonalWords(active).data?.words;
  const ignored = useProofingNoteIgnores(active ? noteId : undefined).data?.words;
  const personalWords = useMemo(() => personal?.map((entry) => entry.word), [personal]);
  useWordListRefresh(schedulerRef, personalWords);
  useWordListRefresh(schedulerRef, ignored);

  useEffect(() => {
    if (!view || !active) return;
    return installMenuTrigger(view);
  }, [view, active]);

  const language = effectiveLanguages(status)[0];
  const dropWord = useCallback(
    (word: string) => {
      if (view && !view.isDestroyed) dispatchProofing(view, { type: 'dropWord', word });
      invalidateRef.current();
    },
    [view],
  );

  return useMemo(
    () => ({ active, paused: active && paused, suppressed, language, languages, actions, dropWord }),
    [active, paused, suppressed, language, languages, actions, dropWord],
  );
}

function firstVisibleBlock(view: EditorView): number | null {
  const scroller = scrollParentOf(view.dom);
  if (!scroller) return 0;
  const editor = view.dom.getBoundingClientRect();
  const top = scroller.getBoundingClientRect().top;
  if (editor.top >= top) return 0;
  const hit = view.posAtCoords({ left: editor.left + editor.width / 2, top: top + 1 });
  return hit ? view.state.doc.resolve(hit.pos).index(0) : null;
}

/** The first list is not a change since nothing was asked yet. */
function useWordListRefresh(
  scheduler: { current: ProofingScheduler | null },
  words: readonly string[] | undefined,
): void {
  const seen = useRef<readonly string[] | null>(null);

  useEffect(() => {
    if (!words) return;
    const before = seen.current;
    seen.current = words;
    if (before) scheduler.current?.forgetWords(changedWords(before, words));
  }, [scheduler, words]);
}
