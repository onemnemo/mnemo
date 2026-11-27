/** What can be done about a marked word: suggest, replace, add to the dictionary, ignore. */

import type { EditorView } from 'prosemirror-view';
import { asOwnUndoStep } from '../editor/history/boundaries';
import type { Rect } from '../editor/floating/position';
import type { ProofingClient } from './client';
import {
  currentIssue,
  dispatchProofing,
  issueAt,
  withProofingMeta,
  type LocatedIssue,
  type ProofingIssue,
} from './proofing-plugin';
import type { ProofingFix, ProofingSuggestion, ProofingSuggestRequest } from './types';

export interface ProofingActionsOptions {
  readonly view: EditorView;
  readonly client: ProofingClient;
  /** The note's languages, read at call time so a settings change is picked up. */
  languages(): readonly string[];
  readonly noteId: string;
  /** Called after the word stops being checkable, so its other marks can go. */
  onWordResolved(word: string): void;
  /** Called after a suggestion is written over an issue in this segment. */
  onIssueResolved(segmentId: string): void;
}

/** What the fixes of an issue are read from. */
interface HasFixes {
  readonly fixes?: readonly ProofingFix[];
}

/** `I` is the issue the actions are about, the body's or the title's. */
export interface ProofingActions<I extends HasFixes = ProofingIssue> {
  /** The fixes that came with the issue, known without asking the checker. */
  fixes(issue: I): readonly ProofingSuggestion[];
  /** The fixes the host sent with the issue, then the dictionary's, in that order. */
  suggest(issue: I): Promise<readonly ProofingSuggestion[]>;
  /** Writes a replacement over the flagged word in one undoable transaction. */
  apply(issue: I, replacement: string): void;
  addToDictionary(issue: I): Promise<void>;
  ignoreInNote(issue: I): Promise<void>;
}

/** The mark under an event target, and its box. */
export function markUnder(view: EditorView, target: EventTarget | null): { located: LocatedIssue; rect: Rect } | null {
  if (!(target instanceof HTMLElement)) return null;
  const mark = target.closest('.proof-mark');
  if (!(mark instanceof HTMLElement)) return null;
  const located = issueAt(view.state, view.posAtDOM(mark, 0));
  return located ? { located, rect: mark.getBoundingClientRect() } : null;
}

/** The issue the caret, or a selection inside one word, is on. */
export function issueAtSelection(view: EditorView): LocatedIssue | null {
  const { from, to } = view.state.selection;
  const located = issueAt(view.state, from);
  return located && to <= located.to ? located : null;
}

/** The fixes that came with an issue, without asking the checker. */
export function fixesOf(issue: HasFixes): readonly ProofingSuggestion[] {
  return (issue.fixes ?? []).map((fix) => ({ replacement: fix.replacement, label: fix.label }));
}

/** The host's fixes, then the checker's, falling back to the host's alone when the checker fails. */
export async function suggestWithFixes(
  client: ProofingClient,
  request: ProofingSuggestRequest,
  issue: HasFixes,
): Promise<readonly ProofingSuggestion[]> {
  const fixes = fixesOf(issue);
  try {
    const answer = await client.suggest(request);
    return [...fixes, ...answer.suggestions];
  } catch {
    return fixes;
  }
}

export function createProofingActions(options: ProofingActionsOptions): ProofingActions {
  const { view, client, noteId } = options;

  function resolveWord(word: string, work: Promise<unknown>): Promise<void> {
    return work.then(() => {
      if (view.isDestroyed) return;
      dispatchProofing(view, { type: 'dropWord', word });
      options.onWordResolved(word);
    });
  }

  return {
    fixes: fixesOf,

    suggest: (issue) =>
      suggestWithFixes(
        client,
        {
          languages: options.languages(),
          noteId,
          text: issue.segmentText,
          start: issue.segmentStart,
          end: issue.segmentEnd,
          ruleId: issue.ruleId,
        },
        issue,
      ),

    // The range is re-read from live state, and a word that no longer matches is left alone.
    apply(issue, replacement) {
      const live = currentIssue(view.state, issue);
      if (!live) return;
      if (view.state.doc.textBetween(live.from, live.to) !== issue.text) return;

      // One past the start, because at the start the marks are the previous node's.
      const marks = view.state.doc.resolve(live.from + 1).marks();
      const tr = view.state.tr;
      if (replacement.length === 0) tr.delete(live.from, live.to);
      else tr.replaceWith(live.from, live.to, view.state.schema.text(replacement, marks));
      view.dispatch(asOwnUndoStep(withProofingMeta(tr, { type: 'resolve', issue })));
      options.onIssueResolved(issue.segmentId);
      view.focus();
    },

    // Unscoped, because a note can be checked in several languages.
    addToDictionary: (issue) => resolveWord(issue.text, client.addPersonalWord(issue.text, null)),
    ignoreInNote: (issue) => resolveWord(issue.text, client.addNoteIgnore(noteId, issue.text)),
  };
}
