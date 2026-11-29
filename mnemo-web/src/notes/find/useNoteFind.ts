// Search runs only here and never inside a transaction.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditorView } from 'prosemirror-view';
import type { BlockRegistry } from '../editor/registry/build';
import { buildReplaceAll, buildReplaceOne } from './replace';
import {
  dispatchFind,
  getFindState,
  subscribeFind,
  type FindPluginState,
} from './find-plugin';
import { scrollToMatch } from './navigate';
import { projectionOf, searchDocument, type FindMatch, type FindOptions } from './search';

const SEARCH_DEBOUNCE_MS = 150;

export interface NoteFind {
  readonly open: boolean;
  readonly query: string;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly replaceOpen: boolean;
  readonly replaceText: string;
  readonly count: number;
  readonly activeIndex: number;
  setQuery(value: string): void;
  setReplaceText(value: string): void;
  toggleCaseSensitive(): void;
  toggleWholeWord(): void;
  toggleReplaceOpen(): void;
  next(): void;
  previous(): void;
  replaceCurrent(): void;
  replaceAll(): void;
  close(): void;
}

function selectionSeed(view: EditorView): string | null {
  const { selection } = view.state;
  if (selection.empty) return null;
  const text = view.state.doc.textBetween(selection.from, selection.to, '\n');
  if (text.length === 0 || text.includes('\n')) return null;
  return text;
}

export function useNoteFind(view: EditorView | null, registry: BlockRegistry): NoteFind {
  const [open, setOpen] = useState(false);
  const [query, setQueryState] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceText, setReplaceTextState] = useState('');
  const [count, setCount] = useState(0);
  const [activeIndex, setActiveIndex] = useState(-1);

  // Refs let the callbacks read current state without rebuilding on each keystroke.
  const queryRef = useRef(query);
  const optionsRef = useRef<FindOptions>({ caseSensitive, wholeWord });
  const replaceTextRef = useRef(replaceText);
  const openRef = useRef(open);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  queryRef.current = query;
  optionsRef.current = { caseSensitive, wholeWord };
  replaceTextRef.current = replaceText;
  openRef.current = open;

  const clearDebounce = useCallback(() => {
    if (debounceRef.current !== null) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
  }, []);

  const searchNow = useCallback(
    (preserve?: { readonly sid: string; readonly start: number; readonly index: number }) => {
      if (!view) return;
      const projection = projectionOf(view.state.doc, registry);
      const matches = searchDocument(projection, queryRef.current, optionsRef.current, view.state.doc);

      let index = matches.length > 0 ? 0 : -1;
      if (preserve && matches.length > 0) {
        const exact = matches.findIndex(
          (match) => match.sid === preserve.sid && match.localRange.start === preserve.start,
        );
        index = exact >= 0 ? exact : Math.min(preserve.index, matches.length - 1);
      }

      dispatchFind(view, { type: 'setSearch', matches, activeIndex: index });
    },
    [view, registry],
  );

  const scheduleSearch = useCallback(
    (preserve?: { readonly sid: string; readonly start: number; readonly index: number }) => {
      clearDebounce();
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        searchNow(preserve);
      }, SEARCH_DEBOUNCE_MS);
    },
    [clearDebounce, searchNow],
  );

  useEffect(() => {
    if (!view) return;
    const onChange = (state: FindPluginState) => {
      const wasOpen = openRef.current;
      // Set the open ref before searchNow. searchNow re-enters this handler synchronously.
      openRef.current = state.open;
      setOpen(state.open);
      setCount(state.matches.length);
      setActiveIndex(state.activeIndex);

      if (state.open && !wasOpen) {
        if (queryRef.current.length === 0) {
          const seed = selectionSeed(view);
          if (seed) {
            queryRef.current = seed;
            setQueryState(seed);
          }
        }
        if (queryRef.current.length > 0) searchNow();
      }

      if (state.stale && state.open) {
        const active = state.matches[state.activeIndex];
        scheduleSearch(
          active
            ? { sid: active.sid, start: active.localRange.start, index: state.activeIndex }
            : undefined,
        );
      }
    };
    return subscribeFind(view, onChange);
  }, [view, searchNow, scheduleSearch]);

  useEffect(() => () => clearDebounce(), [clearDebounce]);

  const setQuery = useCallback(
    (value: string) => {
      setQueryState(value);
      queryRef.current = value;
      scheduleSearch();
    },
    [scheduleSearch],
  );

  const setReplaceText = useCallback((value: string) => {
    setReplaceTextState(value);
    replaceTextRef.current = value;
  }, []);

  const toggleCaseSensitive = useCallback(() => {
    setCaseSensitive((prev) => {
      const next = !prev;
      optionsRef.current = { ...optionsRef.current, caseSensitive: next };
      searchNow();
      return next;
    });
  }, [searchNow]);

  const toggleWholeWord = useCallback(() => {
    setWholeWord((prev) => {
      const next = !prev;
      optionsRef.current = { ...optionsRef.current, wholeWord: next };
      searchNow();
      return next;
    });
  }, [searchNow]);

  const toggleReplaceOpen = useCallback(() => {
    setReplaceOpen((prev) => !prev);
  }, []);

  const step = useCallback(
    (direction: 1 | -1) => {
      if (!view) return;
      const state = getFindState(view.state);
      const total = state.matches.length;
      if (total === 0) return;
      const current = state.activeIndex;
      const index = current < 0 ? (direction > 0 ? 0 : total - 1) : (current + direction + total) % total;
      dispatchFind(view, { type: 'setActive', activeIndex: index });
      const match: FindMatch | undefined = getFindState(view.state).matches[index];
      if (match) scrollToMatch(view, match);
    },
    [view],
  );

  const next = useCallback(() => step(1), [step]);
  const previous = useCallback(() => step(-1), [step]);

  const replaceCurrent = useCallback(() => {
    if (!view) return;
    const state = getFindState(view.state);
    const match = state.matches[state.activeIndex];
    if (!match) return;
    const tr = buildReplaceOne(view.state, match, replaceTextRef.current);
    if (!tr) {
      searchNow();
      return;
    }
    const keepAt = state.activeIndex;
    view.dispatch(tr);
    searchNow({ sid: match.sid, start: match.localRange.start, index: keepAt });
  }, [view, searchNow]);

  const replaceAll = useCallback(() => {
    if (!view) return;
    const result = buildReplaceAll(
      view.state,
      registry,
      queryRef.current,
      optionsRef.current,
      replaceTextRef.current,
    );
    if (!result) return;
    view.dispatch(result.tr);
    searchNow();
  }, [view, registry, searchNow]);

  const close = useCallback(() => {
    if (!view) return;
    clearDebounce();
    dispatchFind(view, { type: 'close' });
    view.focus();
  }, [view, clearDebounce]);

  return {
    open,
    query,
    caseSensitive,
    wholeWord,
    replaceOpen,
    replaceText,
    count,
    activeIndex,
    setQuery,
    setReplaceText,
    toggleCaseSensitive,
    toggleWholeWord,
    toggleReplaceOpen,
    next,
    previous,
    replaceCurrent,
    replaceAll,
    close,
  };
}
