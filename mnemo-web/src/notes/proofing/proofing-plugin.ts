/**
 * The plugin never schedules a check since a chunked mount appends many blocks in one transaction.
 * Past MAX_ISSUES_PER_NOTE existing marks stay and the note reports itself paused.
 */

import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { KEEPS_LOADING } from '../authority/handle';
import { isHistoryRestore } from '../editor/history';
import type { ProofingFix, ProofingTone } from './types';

/**
 * The most marks one note may hold. It sits far above a real note's mistake count and below
 * the point where mapping costs a visible part of a keystroke.
 */
export const MAX_ISSUES_PER_NOTE = 2000;

export interface ProofingIssue {
  readonly segmentId: string;
  readonly text: string;
  readonly kind: string;
  readonly tone: ProofingTone;
  readonly ruleId?: string;
  readonly titleKey?: string;
  readonly messageKey?: string;
  readonly fixes?: readonly ProofingFix[];
  /** The whole segment text so a suggestion can be asked for in context. */
  readonly segmentText: string;
  readonly segmentStart: number;
  readonly segmentEnd: number;
}

export interface LocatedIssue {
  readonly from: number;
  readonly to: number;
  readonly issue: ProofingIssue;
}

interface MarkSpec {
  readonly segmentId: string;
  readonly issue: ProofingIssue;
}

export interface ProofingPluginState {
  readonly marks: DecorationSet;
  readonly count: number;
  readonly paused: boolean;
  /** Segments whose marks the last transaction took out because history changed the word under them. */
  readonly droppedSegmentIds: readonly string[];
}

export type ProofingMeta =
  | {
      readonly type: 'answers';
      readonly segmentIds: readonly string[];
      readonly issues: readonly LocatedIssue[];
      /** Left out when the marks of segments that are gone were already dropped. */
      readonly liveSegmentIds?: readonly string[];
    }
  | { readonly type: 'prune'; readonly liveSegmentIds: readonly string[] }
  | { readonly type: 'dropWord'; readonly word: string }
  /** Matched by identity as its fix is written. */
  | { readonly type: 'resolve'; readonly issue: ProofingIssue }
  | { readonly type: 'clear' };

export const proofingKey = new PluginKey<ProofingPluginState>('notes-proofing');

const EMPTY: ProofingPluginState = {
  marks: DecorationSet.empty,
  count: 0,
  paused: false,
  droppedSegmentIds: [],
};

export function getProofingState(state: EditorState): ProofingPluginState {
  return proofingKey.getState(state) ?? EMPTY;
}

export function dispatchProofing(view: EditorView, meta: ProofingMeta): void {
  view.dispatch(withProofingMeta(view.state.tr, meta).setMeta(KEEPS_LOADING, true));
}

export function withProofingMeta(tr: Transaction, meta: ProofingMeta): Transaction {
  return tr.setMeta(proofingKey, meta);
}

function markFor(located: LocatedIssue): Decoration {
  return Decoration.inline(
    located.from,
    located.to,
    { class: 'proof-mark', 'data-tone': located.issue.tone },
    { segmentId: located.issue.segmentId, issue: located.issue },
  );
}

/** A mark is only dropped by mapping when content is removed. Typing does not need the recount. */
function removedContent(tr: Transaction): boolean {
  return tr.mapping.maps.some((map) => {
    let removed = false;
    map.forEach((oldStart, oldEnd) => {
      if (oldEnd > oldStart) removed = true;
    });
    return removed;
  });
}

/**
 * Marks map forward on their own and no later answer names a vanished segment so orphans must be removed explicitly.
 */
function withoutOrphans(set: DecorationSet, live: ReadonlySet<string>): DecorationSet {
  const orphans = set.find(undefined, undefined, (spec: Partial<MarkSpec>) =>
    spec.segmentId === undefined ? false : !live.has(spec.segmentId),
  );
  return orphans.length > 0 ? set.remove(orphans) : set;
}

function countIn(set: DecorationSet): number {
  let total = 0;
  for (const decoration of set.find()) if (specOf(decoration)) total += 1;
  return total;
}

function specOf(decoration: Decoration): MarkSpec | null {
  const spec = decoration.spec as Partial<MarkSpec>;
  return spec.issue && spec.segmentId !== undefined ? (spec as MarkSpec) : null;
}

function locate(decoration: Decoration): LocatedIssue | null {
  const spec = specOf(decoration);
  return spec ? { from: decoration.from, to: decoration.to, issue: spec.issue } : null;
}

export function proofingIssues(state: EditorState): LocatedIssue[] {
  const out: LocatedIssue[] = [];
  for (const decoration of getProofingState(state).marks.find()) {
    const located = locate(decoration);
    if (located) out.push(located);
  }
  return out;
}

/** A range that strictly contains pos is chosen over one that only touches it. */
export function issueAt(state: EditorState, pos: number): LocatedIssue | null {
  let boundary: LocatedIssue | null = null;
  for (const decoration of getProofingState(state).marks.find(pos, pos)) {
    const located = locate(decoration);
    if (!located) continue;
    if (located.from < pos && pos < located.to) return located;
    boundary ??= located;
  }
  return boundary;
}

/**
 * Matched by identity because mapping keeps the spec. A suggestion applies to this range so an edit made while the
 * menu was open cannot make it overwrite other text.
 */
export function currentIssue(state: EditorState, issue: ProofingIssue): LocatedIssue | null {
  for (const decoration of getProofingState(state).marks.find()) {
    if (specOf(decoration)?.issue === issue) return locate(decoration);
  }
  return null;
}

/**
 * Keyed by view so one editor never sees another's. The scheduler listens here rather than wrapping dispatch to keep the keystroke path clear.
 */
type ProofingListener = (state: ProofingPluginState, docChanged: boolean) => void;

const listeners = new WeakMap<EditorView, Set<ProofingListener>>();

export function subscribeProofing(view: EditorView, listener: ProofingListener): () => void {
  const set = listeners.get(view) ?? new Set<ProofingListener>();
  set.add(listener);
  listeners.set(view, set);
  return () => {
    set.delete(listener);
  };
}

export function proofingPlugin(): Plugin<ProofingPluginState> {
  return new Plugin<ProofingPluginState>({
    key: proofingKey,
    state: {
      init: () => EMPTY,
      apply(tr, old, _oldState, newState): ProofingPluginState {
        const meta = tr.getMeta(proofingKey) as ProofingMeta | undefined;

        let marks = old.marks;
        let mappedCount = old.count;
        let mappedPaused = old.paused;
        // Drops pass on to appended transactions. The listener sees only the last state.
        let dropped: readonly string[] = tr.getMeta('appendedTransaction') ? old.droppedSegmentIds : [];
        if (tr.docChanged) {
          marks = old.marks.map(tr.mapping, tr.doc);

          // Mapping drops a mark whose range collapsed without telling the holder. Recount so an emptied note does not stay paused.
          if (removedContent(tr)) {
            mappedCount = countIn(marks);
            mappedPaused = mappedPaused && mappedCount >= MAX_ISSUES_PER_NOTE;
          }

          // Mapping would put a mark on the replacement word after a redo.
          if (isHistoryRestore(tr)) {
            const stale = marks
              .find()
              .filter((decoration) => tr.doc.textBetween(decoration.from, decoration.to) !== specOf(decoration)?.issue.text);
            if (stale.length > 0) {
              dropped = [...new Set([...dropped, ...stale.flatMap((decoration) => specOf(decoration)?.segmentId ?? [])])];
              marks = marks.remove(stale);
              mappedCount = countIn(marks);
              mappedPaused = mappedPaused && mappedCount >= MAX_ISSUES_PER_NOTE;
            }
          }
        }
        const mapped: ProofingPluginState = {
          ...old,
          marks,
          count: mappedCount,
          paused: mappedPaused,
          droppedSegmentIds: dropped,
        };

        if (!meta) return mapped;
        if (meta.type === 'clear') return EMPTY;

        let next = mapped.marks;
        let paused = mapped.paused;

        if (meta.type === 'dropWord') {
          const word = meta.word.toLocaleLowerCase();
          next = next.remove(
            next.find(
              undefined,
              undefined,
              (spec: Partial<MarkSpec>) => spec.issue?.text.toLocaleLowerCase() === word,
            ),
          );
        } else if (meta.type === 'resolve') {
          next = next.remove(
            next.find(undefined, undefined, (spec: Partial<MarkSpec>) => spec.issue === meta.issue),
          );
        } else if (meta.type === 'prune') {
          next = withoutOrphans(next, new Set(meta.liveSegmentIds));
        } else if (meta.type === 'answers') {
          const replaced = new Set(meta.segmentIds);
          next = next.remove(
            next.find(undefined, undefined, (spec: Partial<MarkSpec>) =>
              spec.segmentId === undefined ? false : replaced.has(spec.segmentId),
            ),
          );
          if (meta.liveSegmentIds) next = withoutOrphans(next, new Set(meta.liveSegmentIds));
        }

        // Read back not adjusted because a running total can drift and leave an empty note full.
        let count = countIn(next);
        paused = paused && count >= MAX_ISSUES_PER_NOTE;

        if (meta.type === 'answers' && meta.issues.length > 0) {
          if (count + meta.issues.length > MAX_ISSUES_PER_NOTE) paused = true;
          else {
            next = next.add(newState.doc, meta.issues.map(markFor));
            count += meta.issues.length;
          }
        }

        return {
          marks: next,
          count,
          paused,
          droppedSegmentIds: mapped.droppedSegmentIds,
        };
      },
    },
    props: {
      decorations(this: Plugin<ProofingPluginState>, state) {
        return this.getState(state)?.marks ?? DecorationSet.empty;
      },
    },
    view(editorView) {
      return {
        update(updated, prevState) {
          const next = proofingKey.getState(updated.state);
          const previous = proofingKey.getState(prevState);
          if (next === undefined || next === previous) return;
          const set = listeners.get(updated);
          if (!set) return;
          const docChanged = prevState.doc !== updated.state.doc;
          for (const listener of set) listener(next, docChanged);
        },
        destroy() {
          listeners.delete(editorView);
        },
      };
    },
  });
}
