/** Checks the saved title as one segment of its own, once per title and per word-list change. */

import { useEffect, useMemo, useState } from 'react';

import { isDictionaryLoading, type ProofingClient } from './client';
import {
  proofingClient,
  useAddNoteIgnore,
  useAddPersonalWord,
  useProofingNoteIgnores,
  useProofingPersonalWords,
} from './status';
import type { ProofingIssue, ProofingSuggestion } from './types';

/** The one segment id the title is checked under. */
export const TITLE_SEGMENT_ID = 'title:0';

export interface UseTitleProofingOptions {
  readonly noteId: string;
  readonly title: string;
  /** The body's marks are live, so the title follows. */
  readonly active: boolean;
  /** The ready languages the note is checked in, in order. */
  readonly languages: readonly string[];
  /** Called once a word is added or ignored, so the body can drop it too. */
  readonly onWordResolved?: (word: string) => void;
  /** Injected by tests. */
  readonly client?: ProofingClient;
}

/** What the title's menu can do about a flagged word. */
export interface TitleProofingActions {
  fixes(issue: ProofingIssue): readonly ProofingSuggestion[];
  suggest(issue: ProofingIssue): Promise<readonly ProofingSuggestion[]>;
  addToDictionary(issue: ProofingIssue): Promise<void>;
  ignoreInNote(issue: ProofingIssue): Promise<void>;
}

export interface TitleProofing {
  /** The text the issues' offsets are into. */
  readonly text: string;
  readonly issues: readonly ProofingIssue[];
  readonly actions: TitleProofingActions;
}

const NO_ISSUES: readonly ProofingIssue[] = [];

export function useTitleProofing(options: UseTitleProofingOptions): TitleProofing {
  const { noteId, title, active, onWordResolved } = options;
  const client = options.client ?? proofingClient;
  const languagesKey = options.languages.join(',');
  const [answer, setAnswer] = useState<{ text: string; issues: readonly ProofingIssue[] }>({
    text: '',
    issues: NO_ISSUES,
  });

  const personalQuery = useProofingPersonalWords(active);
  const ignoresQuery = useProofingNoteIgnores(active ? noteId : undefined);
  const personal = personalQuery.data?.words;
  const ignored = ignoresQuery.data?.words;
  // Asking before both lists are in would answer twice on mount.
  const listsReady = !personalQuery.isPending && !ignoresQuery.isPending;
  const wordsKey = useMemo(
    () => `${personal?.map((entry) => entry.word).join('\n') ?? ''}\n\n${ignored?.join('\n') ?? ''}`,
    [personal, ignored],
  );

  useEffect(() => {
    if (!active || title.trim().length === 0 || languagesKey === '') {
      setAnswer({ text: '', issues: NO_ISSUES });
      return;
    }
    if (!listsReady) return;

    const controller = new AbortController();
    void client
      .check(
        { languages: languagesKey.split(','), noteId, paragraphs: [{ id: TITLE_SEGMENT_ID, text: title }] },
        controller.signal,
      )
      .then((response) => {
        if (controller.signal.aborted) return;
        const issues = response.paragraphs.find((paragraph) => paragraph.id === TITLE_SEGMENT_ID)?.issues ?? NO_ISSUES;
        setAnswer({ text: title, issues });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        // A 503 means the dictionary is still loading and the next language poll asks again.
        if (!isDictionaryLoading(error)) setAnswer({ text: '', issues: NO_ISSUES });
      });
    return () => controller.abort();
  }, [active, title, languagesKey, noteId, client, wordsKey, listsReady]);

  const { mutateAsync: addWord } = useAddPersonalWord();
  const { mutateAsync: addIgnore } = useAddNoteIgnore(noteId);
  const text = answer.text;

  const actions = useMemo<TitleProofingActions>(() => {
    const fixes = (issue: ProofingIssue) =>
      (issue.fixes ?? []).map((fix) => ({ replacement: fix.replacement, label: fix.label }));
    const resolved = (word: string) => {
      const folded = word.toLocaleLowerCase();
      setAnswer((current) => ({
        ...current,
        issues: current.issues.filter((entry) => entry.text.toLocaleLowerCase() !== folded),
      }));
      onWordResolved?.(word);
    };
    return {
      fixes,
      async suggest(issue) {
        const own = fixes(issue);
        try {
          const reply = await client.suggest({
            languages: languagesKey.split(','),
            noteId,
            text,
            start: issue.start,
            end: issue.end,
            ruleId: issue.ruleId,
          });
          return [...own, ...reply.suggestions];
        } catch {
          return own;
        }
      },
      // Unscoped, because a note can be checked in several languages.
      addToDictionary: async (issue) => {
        await addWord({ word: issue.text, language: null });
        resolved(issue.text);
      },
      ignoreInNote: async (issue) => {
        await addIgnore(issue.text);
        resolved(issue.text);
      },
    };
  }, [client, languagesKey, noteId, text, addWord, addIgnore, onWordResolved]);

  return useMemo(() => ({ text, issues: answer.issues, actions }), [text, answer.issues, actions]);
}
