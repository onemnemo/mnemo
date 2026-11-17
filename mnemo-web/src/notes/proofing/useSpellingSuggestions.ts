import { useEffect, useState, type RefObject } from 'react';

import type { ProofingSuggestion } from './types';

/** The most suggestions the menu lists. */
export const MAX_SUGGESTIONS = 5;

/** What is known about one issue's fixes. `settled` is set once the checker has answered. */
interface Suggestions<T> {
  readonly for: T;
  readonly list: readonly ProofingSuggestion[];
  readonly settled: boolean;
}

export interface SpellingSource<T> {
  fixes(issue: T): readonly ProofingSuggestion[];
  suggest(issue: T): Promise<readonly ProofingSuggestion[]>;
}

export interface SpellingRowsState<T> {
  readonly suggestions: Suggestions<T> | null;
  /** Add and Ignore wait for the answer, so a menu opened before it lands is not chosen from by mistake. */
  readonly choosable: boolean;
}

/** Fixes for the marked word a menu is open on. A new `openKey` per open reruns it. */
export function useSpellingSuggestions<T>(
  issue: T | null,
  source: SpellingSource<T> | null,
  contentRef: RefObject<HTMLElement | null>,
  byKeyboard: RefObject<boolean>,
  openKey: unknown,
): SpellingRowsState<T> {
  const [answer, setAnswer] = useState<Suggestions<T> | null>(null);
  // An answer for another word is not this word's, so it counts as none.
  const suggestions = answer && issue && answer.for === issue ? answer : null;

  useEffect(() => {
    if (!issue || !source) return;
    setAnswer({ for: issue, list: source.fixes(issue).slice(0, MAX_SUGGESTIONS), settled: false });
    let current = true;
    void source.suggest(issue).then((list) => {
      if (current) setAnswer({ for: issue, list: list.slice(0, MAX_SUGGESTIONS), settled: true });
    });
    return () => {
      current = false;
    };
  }, [issue, source, openKey]);

  const choosable = suggestions !== null && (suggestions.list.length > 0 || suggestions.settled);
  useEffect(() => {
    if (!choosable || !byKeyboard.current) return;
    contentRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([data-disabled])')?.focus();
  }, [choosable, suggestions?.for, contentRef, byKeyboard, openKey]);

  return { suggestions, choosable };
}
