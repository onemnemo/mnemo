// @vitest-environment jsdom

/** What choosing a fix does to the document, and what the word actions do to the marks. */

import { EditorView } from 'prosemirror-view';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildNoteEditState } from '../edit/build-edit-state';
import type { InlineSpan } from '../model/types';
import type { ProofingClient } from './client';
import { blockOf, boldText, equation, italicText, liveSegmentIds, locatedIssueFor, text } from './fixtures';
import { createProofingActions, fixesOf, suggestWithFixes } from './proofing-actions';
import { proofingIssues, proofingKey, type LocatedIssue } from './proofing-plugin';
import type { ProofingSuggestRequest } from './types';

interface Calls {
  personal: { word: string; language: string | null | undefined }[];
  ignores: string[];
  resolved: string[];
  resolvedSegments: string[];
  suggests: ProofingSuggestRequest[];
}

let noteLanguages: string[] = ['en-US'];

function stubClient(calls: Calls) {
  return {
    suggest: (request: ProofingSuggestRequest) => {
      calls.suggests.push(request);
      return Promise.resolve({ suggestions: [{ replacement: 'wrong' }, { replacement: 'world' }] });
    },
    addPersonalWord: (word: string, language?: string | null) => {
      calls.personal.push({ word, language });
      return Promise.resolve();
    },
    addNoteIgnore: (_noteId: string, word: string) => {
      calls.ignores.push(word);
      return Promise.resolve();
    },
  } as unknown as ProofingClient;
}

function harness(...spans: InlineSpan[]) {
  const built = buildNoteEditState([blockOf({ sid: 'a', spans })]);
  if (!built.ok) throw new Error('quarantined');
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const view = new EditorView(mount, { state: built.state });
  const calls: Calls = { personal: [], ignores: [], resolved: [], resolvedSegments: [], suggests: [] };
  // A contenteditable is not reliably focusable under jsdom, so the hand-back is spied.
  const focus = vi.spyOn(view, 'focus').mockImplementation(() => undefined);
  const actions = createProofingActions({
    view,
    client: stubClient(calls),
    noteId: 'note',
    languages: () => noteLanguages,
    onWordResolved: (word) => calls.resolved.push(word),
    onIssueResolved: (segmentId) => calls.resolvedSegments.push(segmentId),
  });
  return {
    view,
    calls,
    actions,
    focused: () => focus.mock.calls.length,
    mark(word: string, over?: Parameters<typeof locatedIssueFor>[3]): LocatedIssue {
      const located = locatedIssueFor(view.state.doc, 'a', word, over);
      view.dispatch(
        view.state.tr.setMeta(proofingKey, {
          type: 'answers',
          liveSegmentIds: liveSegmentIds(view.state.doc),
          segmentIds: [located.issue.segmentId],
          issues: [located],
        }),
      );
      return located;
    },
  };
}

/** The marks on the text node holding `word`, walked because an atom has a position but no text. */
function marksOn(view: EditorView, word: string): string[] {
  let names: string[] | null = null;
  view.state.doc.descendants((node) => {
    if (names) return false;
    if (node.isText && (node.text ?? '').includes(word)) names = node.marks.map((mark) => mark.type.name);
    return true;
  });
  return names ?? [];
}

afterEach(() => {
  noteLanguages = ['en-US'];
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('proofing actions', () => {
  it('writes the replacement in one transaction', () => {
    const h = harness(text('wrold cat sat'));
    const located = h.mark('wrold');
    const before = h.view.state.doc;
    const dispatch = vi.spyOn(h.view, 'dispatch');

    h.actions.apply(located.issue, 'wrong');

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(h.view.state.doc.textContent).toBe('wrong cat sat');
    expect(h.view.state.doc).not.toBe(before);
    expect(h.focused()).toBe(1);
  });

  it('takes the mark off the repaired word', () => {
    const h = harness(text('wrold cat sat'));
    const located = h.mark('wrold');
    expect(proofingIssues(h.view.state)).toHaveLength(1);

    h.actions.apply(located.issue, 'wrong');

    expect(proofingIssues(h.view.state)).toHaveLength(0);
    expect(h.calls.resolvedSegments).toEqual([located.issue.segmentId]);
  });

  it('keeps a plain word plain when the run before it is bold', () => {
    const h = harness(boldText('Hello'), text('wrold done'));
    const located = h.mark('wrold');
    h.actions.apply(located.issue, 'wrong');

    expect(h.view.state.doc.textContent).toBe('Hellowrong done');
    expect(marksOn(h.view, 'Hello')).toEqual(['strong']);
    expect(marksOn(h.view, 'wrong')).toEqual([]);
  });

  it('keeps an italic word italic when an atom sits in front of it', () => {
    const h = harness(text('x '), equation('\\alpha'), italicText('wrold done'));
    const located = h.mark('wrold');
    h.actions.apply(located.issue, 'wrong');

    expect(h.view.state.doc.textContent).toContain('wrong done');
    expect(marksOn(h.view, 'wrong')).toEqual(['em']);
  });

  it('refuses to write when the flagged word is no longer there', () => {
    const h = harness(text('wrold cat sat'));
    const located = h.mark('wrold');
    h.view.dispatch(h.view.state.tr.insertText('world', located.from, located.to));
    const repaired = h.view.state.doc.textContent;

    h.actions.apply(located.issue, 'wrong');

    expect(h.view.state.doc.textContent).toBe(repaired);
    expect(h.calls.resolvedSegments).toEqual([]);
  });

  it('asks for suggestions in every language the note is checked in', async () => {
    noteLanguages = ['es-ES', 'en-US'];
    const h = harness(text('wrold cat sat'));
    const located = h.mark('wrold');

    const answer = await h.actions.suggest(located.issue);

    expect(answer.map((fix) => fix.replacement)).toEqual(['wrong', 'world']);
    expect(h.calls.suggests).toEqual([
      {
        languages: ['es-ES', 'en-US'],
        noteId: 'note',
        text: located.issue.segmentText,
        start: located.issue.segmentStart,
        end: located.issue.segmentEnd,
        ruleId: undefined,
      },
    ]);
  });

  it('puts the fixes that came with the issue first, and offers them without the client', async () => {
    const h = harness(text('wrold cat sat'));
    const located = h.mark('wrold', { fixes: [{ replacement: 'world' }] });

    expect(h.actions.fixes(located.issue).map((fix) => fix.replacement)).toEqual(['world']);
    expect(h.calls.suggests).toEqual([]);
    const all = await h.actions.suggest(located.issue);
    expect(all.map((fix) => fix.replacement)).toEqual(['world', 'wrong', 'world']);
  });

  it('adds the word unscoped, and clears its marks', async () => {
    noteLanguages = ['es-ES', 'en-US'];
    const h = harness(text('wrold cat wrold'));
    const located = h.mark('wrold');
    expect(proofingIssues(h.view.state)).toHaveLength(1);

    await h.actions.addToDictionary(located.issue);

    expect(h.calls.personal).toEqual([{ word: 'wrold', language: null }]);
    expect(h.calls.resolved).toEqual(['wrold']);
    expect(proofingIssues(h.view.state)).toHaveLength(0);
  });

  it('ignores the word in this note, and clears its marks', async () => {
    const h = harness(text('wrold cat sat'));
    const located = h.mark('wrold');

    await h.actions.ignoreInNote(located.issue);

    expect(h.calls.ignores).toEqual(['wrold']);
    expect(h.calls.resolved).toEqual(['wrold']);
    expect(proofingIssues(h.view.state)).toHaveLength(0);
  });
});

describe('suggestWithFixes', () => {
  const request: ProofingSuggestRequest = { languages: ['en-US'], noteId: 'n', text: 'helo', start: 0, end: 4 };
  const issue = { fixes: [{ replacement: 'hello', label: 'Fix', extra: 1 }] };

  it('keeps only the replacement and label of a fix', () => {
    expect(fixesOf(issue)).toEqual([{ replacement: 'hello', label: 'Fix' }]);
    expect(fixesOf({})).toEqual([]);
  });

  it('puts the host fixes ahead of the checker answer', async () => {
    const client = { suggest: () => Promise.resolve({ suggestions: [{ replacement: 'help' }] }) } as unknown as ProofingClient;
    expect(await suggestWithFixes(client, request, issue)).toEqual([
      { replacement: 'hello', label: 'Fix' },
      { replacement: 'help' },
    ]);
  });

  it('falls back to the host fixes when the checker fails', async () => {
    const client = { suggest: () => Promise.reject(new Error('down')) } as unknown as ProofingClient;
    expect(await suggestWithFixes(client, request, issue)).toEqual([{ replacement: 'hello', label: 'Fix' }]);
  });
});
