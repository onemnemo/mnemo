/**
 * One request is in flight at a time and it starts in an idle callback. Answers are kept per segment text so undo
 * and redo redraw marks without a request.
 */

import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { whenIdle } from '@/lib/idle';
import type { BlockRegistry } from '../editor/registry/build';
import { dispatchProofing, getProofingState, type LocatedIssue } from './proofing-plugin';
import { checkableSegments, firstSegmentOf, resolveRange, type CheckableSegment } from './segments';
import { isDictionaryLoading, type ProofingClient } from './client';
import {
  MAX_CHARACTERS_PER_REQUEST,
  MAX_PARAGRAPHS_PER_REQUEST,
  type ProofingCheckResponse,
  type ProofingIssue as WireIssue,
} from './types';

/**
 * Segments per request. The host takes about as long per segment at any size. A large batch saves round trips and
 * redraws.
 */
const DEFAULT_BATCH_SIZE = MAX_PARAGRAPHS_PER_REQUEST;
/**
 * About a screen of segments from the first visible block. They are requested first and alone so their marks
 * appear sooner.
 */
const VISIBLE_BATCH_SIZE = 50;
const DEFAULT_DEBOUNCE_MS = 400;
const DEFAULT_RETRY_MS = 2000;
/** Where idle callbacks do not exist the flat delay is used. */
const IDLE_TIMEOUT_MS = 500;

const MAX_ISSUES_PER_SEGMENT = 25;

/** Least number of answers kept before those for text the note no longer holds are dropped. */
const MAX_REMEMBERED_KEYS = 20_000;

export type ProofingSchedule = (run: () => void) => () => void;

export function idleSchedule(run: () => void): () => void {
  return whenIdle(run, { timeoutMs: IDLE_TIMEOUT_MS });
}

export interface ProofingSchedulerOptions {
  readonly view: EditorView;
  readonly registry: BlockRegistry;
  readonly noteId: string;
  /** Ordered and every one of them ready. A word is correct when any of them lists it. */
  readonly languages: readonly string[];
  readonly client: ProofingClient;
  readonly schedule?: ProofingSchedule;
  readonly batchSize?: number;
  /** The index of the first top-level block on screen, or null when it is not known. */
  readonly firstVisibleBlock?: () => number | null;
  readonly debounceMs?: number;
  readonly retryMs?: number;
  /** Least number of answers kept before stale ones are dropped. */
  readonly rememberedKeys?: number;
}

export interface ProofingScheduler {
  start(): void;
  /** Segments dropped by the edit are drawn again by the next pass. */
  noteEdit(droppedSegmentIds?: readonly string[]): void;
  /** Words arrive composed and lowercased so they match the folded segment text. */
  forgetWords(words: readonly string[]): void;
  /** A mark removed outside a pass is redrawn by the next pass. */
  forgetDrawn(segmentId: string): void;
  destroy(): void;
}

export function createProofingScheduler(options: ProofingSchedulerOptions): ProofingScheduler {
  const { view, registry, noteId, languages, client } = options;
  /** The set this scheduler exists for in the form the answer echoes back. */
  const identity = languages.join(',');
  const schedule = options.schedule ?? idleSchedule;
  const batchSize = Math.min(options.batchSize ?? DEFAULT_BATCH_SIZE, MAX_PARAGRAPHS_PER_REQUEST);
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const retryMs = options.retryMs ?? DEFAULT_RETRY_MS;
  const rememberedKeys = options.rememberedKeys ?? MAX_REMEMBERED_KEYS;

  /** An empty array means the text was checked and found clean. */
  const answers = new Map<string, readonly WireIssue[]>();
  /** Missing means the next pass redraws the segment. */
  const drawnKey = new Map<string, string>();
  /** Segments whose batch has failed once. A second failure retires them. */
  const failedOnce = new Set<string>();

  let destroyed = false;
  let cancelTick: (() => void) | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: AbortController | null = null;
  /** One retry per busy dictionary then the next edit wakes it again. */
  let retriedWhileLoading = false;
  let seenSegmentIds = new Set<string>();
  /**
   * The segment list the last pass reconciled and drew. The flag is set when something since requires a redraw
   * anyway.
   */
  let passedSegments: readonly CheckableSegment[] | null = null;
  let redrawWanted = true;
  /** Where the next batch starts looking in that list. Segments before it were all answered. */
  let scanFrom = 0;

  function keyOf(segment: CheckableSegment): string {
    return `${noteId}|${segment.sid}:${String(segment.segmentIndex)}|${segment.hash}`;
  }

  function clearTick(): void {
    cancelTick?.();
    cancelTick = null;
  }

  function scheduleTick(): void {
    if (destroyed || cancelTick) return;
    cancelTick = schedule(() => {
      cancelTick = null;
      pump();
    });
  }

  function visibleBatch(segments: readonly CheckableSegment[]): CheckableSegment[] {
    const block = options.firstVisibleBlock?.() ?? null;
    if (block === null) return [];
    const start = firstSegmentOf(segments, block);
    const batch: CheckableSegment[] = [];
    let characters = 0;
    for (const segment of segments.slice(start, start + Math.min(batchSize, VISIBLE_BATCH_SIZE))) {
      if (answers.has(keyOf(segment))) continue;
      if (batch.length > 0 && characters + segment.text.length > MAX_CHARACTERS_PER_REQUEST) break;
      batch.push(segment);
      characters += segment.text.length;
    }
    return batch;
  }

  function nextBatch(segments: readonly CheckableSegment[]): CheckableSegment[] {
    const batch: CheckableSegment[] = [];
    let characters = 0;
    for (let i = scanFrom; i < segments.length; i += 1) {
      const segment = segments[i];
      if (answers.has(keyOf(segment))) {
        if (batch.length === 0) scanFrom = i + 1;
        continue;
      }
      if (batch.length > 0 && characters + segment.text.length > MAX_CHARACTERS_PER_REQUEST) break;
      batch.push(segment);
      characters += segment.text.length;
      if (batch.length >= batchSize) break;
    }
    return batch;
  }

  function locate(doc: PMNode, segment: CheckableSegment, issues: readonly WireIssue[]): LocatedIssue[] {
    const out: LocatedIssue[] = [];
    for (const issue of issues.slice(0, MAX_ISSUES_PER_SEGMENT)) {
      const range = resolveRange(doc, segment, issue.start, issue.end, issue.text);
      if (!range) continue;
      out.push({
        from: range.from,
        to: range.to,
        issue: {
          segmentId: segment.id,
          text: issue.text,
          kind: issue.kind,
          tone: issue.tone,
          ruleId: issue.ruleId,
          titleKey: issue.titleKey,
          messageKey: issue.messageKey,
          fixes: issue.fixes,
          segmentText: segment.text,
          segmentStart: issue.start,
          segmentEnd: issue.end,
        },
      });
    }
    return out;
  }

  /** Dispatches only when the set shrank so an unchanged note costs nothing. */
  function reconcile(segments: readonly CheckableSegment[]): void {
    const live = new Set(segments.map((segment) => segment.id));
    let shrank = false;
    for (const id of seenSegmentIds) {
      if (!live.has(id)) {
        shrank = true;
        drawnKey.delete(id);
      }
    }
    seenSegmentIds = live;
    if (shrank) dispatchProofing(view, { type: 'prune', liveSegmentIds: [...live] });
  }

  /** Makes undo and retyping show the right marks without a request. */
  function redraw(segments: readonly CheckableSegment[]): void {
    const doc = view.state.doc;
    const segmentIds: string[] = [];
    const placed: LocatedIssue[] = [];
    let moved = false;

    for (const segment of segments) {
      const key = keyOf(segment);
      const answer = answers.get(key);
      if (answer === undefined) continue;
      if (drawnKey.get(segment.id) === key) continue;
      moved = true;
      segmentIds.push(segment.id);
      placed.push(...locate(doc, segment, answer));
      drawnKey.set(segment.id, key);
    }

    if (!moved) return;
    dispatchProofing(view, {
      type: 'answers',
      segmentIds,
      issues: placed,
      liveSegmentIds: segments.map((segment) => segment.id),
    });
  }

  /** A substring match may re-check a paragraph too often but never misses a word. */
  function mentionsAny(text: string, words: readonly string[]): boolean {
    const haystack = text.normalize('NFC').toLowerCase();
    return words.some((word) => haystack.includes(word));
  }

  function pump(): void {
    if (destroyed) return;
    const segments = checkableSegments(view.state.doc, registry);
    // An unchanged note with nothing forgotten has nothing to reconcile or redraw. This keeps a long first pass
    // from walking the note once per batch.
    if (segments !== passedSegments || redrawWanted) {
      if (segments !== passedSegments) scanFrom = 0;
      passedSegments = segments;
      redrawWanted = false;
      // Runs before the cap check because it can bring a paused note back under the cap.
      reconcile(segments);
      // Runs locally while a request is in flight and needs no network.
      redraw(segments);
    }

    // Only the network half waits for the request in flight.
    if (inFlight) return;

    // Past the note cap nothing can be drawn so no request is sent. Answers stay on file for when the note drops under the cap.
    if (getProofingState(view.state).paused) return;
    // Checked before every batch so scrolling during a long pass moves it to the new screen.
    let batch = scanFrom < segments.length ? visibleBatch(segments) : [];
    if (batch.length === 0) batch = nextBatch(segments);
    if (batch.length === 0) return;

    const controller = new AbortController();
    inFlight = controller;
    void client
      .check(
        {
          languages,
          noteId,
          paragraphs: batch.map((segment) => ({ id: segment.id, text: segment.text })),
        },
        controller.signal,
      )
      .then((response) => {
        inFlight = null;
        if (destroyed) return;
        retriedWhileLoading = false;
        applyAnswers(batch, response);
        scheduleTick();
      })
      .catch((error: unknown) => {
        inFlight = null;
        if (destroyed) return;

        // A loading dictionary refuses every batch so only one retry is made until the next edit.
        if (isDictionaryLoading(error)) {
          if (retriedWhileLoading) return;
          retriedWhileLoading = true;
          retryTimer = setTimeout(() => {
            retryTimer = null;
            pump();
          }, retryMs);
          return;
        }

        // Other errors belong to this batch. Retry once then file the batch as clean so the pass goes on.
        const keys = batch.map(keyOf);
        if (keys.every((key) => failedOnce.has(key))) {
          for (const key of keys) answers.set(key, []);
        } else {
          for (const key of keys) failedOnce.add(key);
        }
        scheduleTick();
      });
  }

  // Answers for text the note no longer holds are dropped. A note with more segments than the limit keeps all of
  // its own answers or its pass would start over forever.
  function forgetStale(live: ReadonlyMap<string, CheckableSegment>): void {
    const kept = new Set<string>();
    for (const segment of live.values()) kept.add(keyOf(segment));
    for (const key of answers.keys()) if (!kept.has(key)) answers.delete(key);
    for (const [id, key] of drawnKey) if (!kept.has(key)) drawnKey.delete(id);
  }

  const byIdOf = new WeakMap<readonly CheckableSegment[], Map<string, CheckableSegment>>();
  // One lookup per version of the note so each answer of a long pass does not index every segment again.
  function segmentsById(segments: readonly CheckableSegment[]): Map<string, CheckableSegment> {
    let found = byIdOf.get(segments);
    if (!found) {
      found = new Map(segments.map((segment) => [segment.id, segment]));
      byIdOf.set(segments, found);
    }
    return found;
  }

  function applyAnswers(batch: readonly CheckableSegment[], response: ProofingCheckResponse): void {
    // A language change rebuilds this scheduler so a mismatched answer is stale. File the batch as clean rather than re-asking.
    if (response.languages.join(',') !== identity) {
      for (const key of batch.map(keyOf)) answers.set(key, []);
      return;
    }

    const doc = view.state.doc;
    const segments = checkableSegments(doc, registry);
    const live = segmentsById(segments);
    const byId = new Map(response.paragraphs.map((paragraph) => [paragraph.id, paragraph]));

    const segmentIds: string[] = [];
    const placed: LocatedIssue[] = [];

    if (answers.size >= Math.max(rememberedKeys, 2 * live.size)) forgetStale(live);

    // Walks the request not the response. A segment missing from the response counts as clean or it would be asked again forever.
    for (const request of batch) {
      const current = live.get(request.id);
      if (!current || current.hash !== request.hash) continue;

      const key = keyOf(request);
      const issues = byId.get(request.id)?.issues ?? [];
      answers.set(key, issues);
      drawnKey.set(request.id, key);
      segmentIds.push(request.id);
      placed.push(...locate(doc, current, issues));
    }

    if (segmentIds.length === 0) return;
    dispatchProofing(view, {
      type: 'answers',
      segmentIds,
      issues: placed,
      // The last pass already dropped the marks of segments this version of the note no longer has.
      liveSegmentIds: segments === passedSegments ? undefined : [...live.keys()],
    });
  }

  return {
    start(): void {
      if (destroyed) return;
      scheduleTick();
    },

    forgetWords(words: readonly string[]): void {
      if (destroyed || words.length === 0) return;

      let touched = false;
      for (const segment of checkableSegments(view.state.doc, registry)) {
        if (!mentionsAny(segment.text, words)) continue;
        // Also drops the drawn key so the next answer is drawn rather than compared.
        const key = keyOf(segment);
        failedOnce.delete(key);
        drawnKey.delete(segment.id);
        if (answers.delete(key)) touched = true;
      }
      redrawWanted = true;
      scanFrom = 0;

      if (touched) scheduleTick();
    },

    forgetDrawn(segmentId: string): void {
      if (destroyed) return;
      drawnKey.delete(segmentId);
      redrawWanted = true;
    },

    noteEdit(droppedSegmentIds = []): void {
      if (destroyed) return;
      for (const id of droppedSegmentIds) drawnKey.delete(id);
      if (droppedSegmentIds.length > 0) redrawWanted = true;
      retriedWhileLoading = false;
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        pump();
      }, debounceMs);
    },

    destroy(): void {
      destroyed = true;
      clearTick();
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      if (retryTimer !== null) clearTimeout(retryTimer);
      debounceTimer = null;
      retryTimer = null;
      inFlight?.abort();
      inFlight = null;
    },
  };
}
