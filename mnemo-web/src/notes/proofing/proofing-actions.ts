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
  /** Read at call time so a settings change is picked up. */
  languages(): readonly string[];
  readonly noteId: string;
  /** Called after the word stops being checkable so its other marks can go. */
  onWordResolved(word: string): void;
  onIssueResolved(segmentId: string): void;
}

interface HasFixes {
  readonly fixes?: readonly ProofingFix[];
}

export interface ProofingActions<I extends HasFixes = ProofingIssue> {
  fixes(issue: I): readonly ProofingSuggestion[];
  suggest(issue: I): Promise<readonly ProofingSuggestion[]>;
  apply(issue: I, replacement: string): void;
  addToDictionary(issue: I): Promise<void>;
  ignoreInNote(issue: I): Promise<void>;
}

export function markUnder(view: EditorView, target: EventTarget | null): { located: LocatedIssue; rect: Rect } | null {
  if (!(target instanceof HTMLElement)) return null;
  const mark = target.closest('.proof-mark');
  if (!(mark instanceof HTMLElement)) return null;
  const located = issueAt(view.state, view.posAtDOM(mark, 0));
  return located ? { located, rect: mark.getBoundingClientRect() } : null;
}

export function issueAtSelection(view: EditorView): LocatedIssue | null {
  const { from, to } = view.state.selection;
  const located = issueAt(view.state, from);
  return located && to <= located.to ? located : null;
}

export function fixesOf(issue: HasFixes): readonly ProofingSuggestion[] {
  return (issue.fixes ?? []).map((fix) => ({ replacement: fix.replacement, label: fix.label }));
}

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

    // The range is re-read from live state so an edit made while the menu was open cannot be overwritten.
    apply(issue, replacement) {
      const live = currentIssue(view.state, issue);
      if (!live) return;
      if (view.state.doc.textBetween(live.from, live.to) !== issue.text) return;

      // One past the start because at the start the marks belong to the previous node.
      const marks = view.state.doc.resolve(live.from + 1).marks();
      const tr = view.state.tr;
      if (replacement.length === 0) tr.delete(live.from, live.to);
      else tr.replaceWith(live.from, live.to, view.state.schema.text(replacement, marks));
      view.dispatch(asOwnUndoStep(withProofingMeta(tr, { type: 'resolve', issue })));
      options.onIssueResolved(issue.segmentId);
      view.focus();
    },

    // Unscoped because a note can be checked in several languages.
    addToDictionary: (issue) => resolveWord(issue.text, client.addPersonalWord(issue.text, null)),
    ignoreInNote: (issue) => resolveWord(issue.text, client.addNoteIgnore(noteId, issue.text)),
  };
}
