import { EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { asOwnUndoStep } from '../editor/history/boundaries';
import { editorHistory, redo, undo } from '../editor/history';
import { blockOf, docOf, registry, schema, text } from './fixtures';
import {
  MAX_ISSUES_PER_NOTE,
  getProofingState,
  proofingIssues,
  proofingPlugin,
  withProofingMeta,
} from './proofing-plugin';
import { createProofingScheduler, type ProofingSchedule } from './scheduler';
import type { ProofingCheckRequest, ProofingCheckResponse } from './types';
import type { ProofingClient } from './client';

function stateOf(values: readonly string[]): EditorState {
  return EditorState.create({
    schema,
    doc: docOf(values.map((value, index) => blockOf({ sid: `s${String(index)}`, spans: [text(value)] }))),
    plugins: [proofingPlugin()],
  });
}

function fakeView(initial: EditorState) {
  let state = initial;
  let changed: ((state: EditorState) => void) | null = null;
  const apply = (tr: Transaction) => {
    state = state.apply(tr);
    if (tr.docChanged) changed?.(state);
  };
  const view = {
    get state() {
      return state;
    },
    dispatch: apply,
    isDestroyed: false,
  };
  return {
    view: view as unknown as EditorView,
    current: () => state,
    edit: (change: (tr: Transaction) => Transaction) => {
      apply(change(state.tr));
    },
    onChange: (listener: (state: EditorState) => void) => {
      changed = listener;
    },
  };
}

function manualSchedule() {
  const queue: (() => void)[] = [];
  const schedule: ProofingSchedule = (run) => {
    queue.push(run);
    return () => {
      const at = queue.indexOf(run);
      if (at >= 0) queue.splice(at, 1);
    };
  };
  return {
    schedule,
    pending: () => queue.length,
    run: () => {
      const next = queue.shift();
      next?.();
    },
  };
}

type CheckHandler = (request: ProofingCheckRequest) => Promise<ProofingCheckResponse>;

const flagFirstWord: CheckHandler = (request) =>
  Promise.resolve({
    languages: request.languages,
    paragraphs: request.paragraphs.map((paragraph) => {
      const word = /\p{L}+/u.exec(paragraph.text);
      return {
        id: paragraph.id,
        issues: word
          ? [
              {
                start: word.index,
                end: word.index + word[0].length,
                text: word[0],
                kind: 'spelling',
                tone: 'error' as const,
              },
            ]
          : [],
      };
    }),
  });

function flagWords(set: ReadonlySet<string>): CheckHandler {
  return (request) =>
    Promise.resolve({
      languages: request.languages,
      paragraphs: request.paragraphs.map((paragraph) => ({
        id: paragraph.id,
        issues: [...paragraph.text.matchAll(/\p{L}[\p{L}\d]*/gu)]
          .filter((match) => set.has(match[0]))
          .map((match) => ({
            start: match.index,
            end: match.index + match[0].length,
            text: match[0],
            kind: 'spelling',
            tone: 'error' as const,
          })),
      })),
    });
}

const flagEveryWord: CheckHandler = (request) =>
  Promise.resolve({
    languages: request.languages,
    paragraphs: request.paragraphs.map((paragraph) => ({
      id: paragraph.id,
      issues: [...paragraph.text.matchAll(/\p{L}[\p{L}\d]*/gu)].map((match) => ({
        start: match.index,
        end: match.index + match[0].length,
        text: match[0],
        kind: 'spelling',
        tone: 'error' as const,
      })),
    })),
  });

function stubClient(handler: CheckHandler) {
  const requests: ProofingCheckRequest[] = [];
  const client = {
    check(request: ProofingCheckRequest) {
      requests.push(request);
      return handler(request);
    },
  } as unknown as ProofingClient;
  return { client, requests };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the proofing scheduler', () => {
  it('sends one batch per scheduled tick, never a request per block', async () => {
    const host = fakeView(stateOf(Array.from({ length: 120 }, (_unused, i) => `block ${String(i)} teh`)));
    const clock = manualSchedule();
    const { client, requests } = stubClient(flagFirstWord);

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
      batchSize: 50,
    });

    scheduler.start();
    expect(requests).toHaveLength(0);

    clock.run();
    expect(requests).toHaveLength(1);
    expect(requests[0].paragraphs).toHaveLength(50);

    await flush();
    clock.run();
    await flush();
    clock.run();
    await flush();

    expect(requests.map((request) => request.paragraphs.length)).toEqual([50, 50, 20]);
    expect(proofingIssues(host.current())).toHaveLength(120);
    scheduler.destroy();
  });

  it('asks for the blocks on screen first, then for the rest in large batches', async () => {
    const host = fakeView(stateOf(Array.from({ length: 700 }, (_unused, i) => `block ${String(i)} teh`)));
    const clock = manualSchedule();
    const { client, requests } = stubClient(flagWords(new Set()));
    let visible = 400;
    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
      firstVisibleBlock: () => visible,
    });

    scheduler.start();
    for (let i = 0; i < 2; i += 1) {
      clock.run();
      await flush();
    }
    visible = 660;
    while (clock.pending() > 0) {
      clock.run();
      await flush();
    }

    const asked = requests.map((request) => request.paragraphs.map((paragraph) => Number(paragraph.id.slice(1).split(':')[0])));
    expect(asked.map((ids) => [ids[0], ids.length])).toEqual([[400, 50], [0, 200], [660, 40], [200, 200], [450, 200], [650, 10]]);
    expect(new Set(asked.flat()).size).toBe(700);
    scheduler.destroy();
  });

  it('waits out a run of keystrokes and then asks about the one segment that changed', async () => {
    const host = fakeView(stateOf(['alpha teh', 'beta recieve']));
    const clock = manualSchedule();
    const { client, requests } = stubClient(flagFirstWord);

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    });

    scheduler.start();
    clock.run();
    await flush();
    expect(requests).toHaveLength(1);

    for (let i = 0; i < 4; i += 1) {
      host.edit((tr) => tr.insertText('x', 3));
      scheduler.noteEdit();
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(requests).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(400);
    await flush();

    expect(requests).toHaveLength(2);
    expect(requests[1].paragraphs).toHaveLength(1);
    expect(requests[1].paragraphs[0].text).toContain('xxxx');
  });

  it('drops an answer about text the user has already replaced', async () => {
    const host = fakeView(stateOf(['alpha teh']));
    const clock = manualSchedule();
    const gate: { release?: () => void } = {};
    const { client, requests } = stubClient(
      (request) =>
        new Promise<ProofingCheckResponse>((resolve) => {
          gate.release = () => void flagFirstWord(request).then(resolve);
        }),
    );

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    });

    scheduler.start();
    clock.run();
    expect(requests).toHaveLength(1);

    host.edit((tr) => tr.insertText('rewritten ', 3));
    expect(host.current().doc.textContent).toContain('rewritten');
    gate.release?.();
    await flush();

    expect(proofingIssues(host.current())).toHaveLength(0);
    scheduler.destroy();
  });

  it('drops an answer over languages that are no longer the ones being checked', async () => {
    const host = fakeView(stateOf(['alpha teh']));
    const clock = manualSchedule();
    const { client } = stubClient((request) =>
      flagFirstWord(request).then((answer) => ({ ...answer, languages: ['de-DE'] })),
    );

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    });

    scheduler.start();
    clock.run();
    await flush();

    expect(proofingIssues(host.current())).toHaveLength(0);
    scheduler.destroy();
  });

  it('files a mismatched answer rather than asking the same question again', async () => {
    const host = fakeView(stateOf(['alpha teh', 'beta recieve', 'gamma seperate']));
    const clock = manualSchedule();
    const { client, requests } = stubClient((request) =>
      flagFirstWord(request).then((answer) => ({ ...answer, languages: ['en-US', 'es-ES'] })),
    );

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
      batchSize: 1,
    });

    scheduler.start();
    for (let attempt = 0; attempt < 50 && clock.pending() > 0; attempt += 1) {
      clock.run();
      await flush();
    }

    expect(clock.pending()).toBe(0);
    expect(requests).toHaveLength(3);
    expect(proofingIssues(host.current())).toHaveLength(0);
    scheduler.destroy();
  });

  it('applies nothing once it has been destroyed, which is what a note switch does', async () => {
    const host = fakeView(stateOf(['alpha teh']));
    const clock = manualSchedule();
    const gate: { release?: (answer: ProofingCheckResponse) => void } = {};
    const { client, requests } = stubClient(
      () =>
        new Promise<ProofingCheckResponse>((resolve) => {
          gate.release = resolve;
        }),
    );

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note-a',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    });

    scheduler.start();
    clock.run();
    expect(requests).toHaveLength(1);

    scheduler.destroy();
    gate.release?.({
      languages: ['en-US'],
      paragraphs: [{ id: requests[0].paragraphs[0].id, issues: [{ start: 6, end: 9, text: 'teh', kind: 'spelling', tone: 'error' }] }],
    });
    await flush();

    expect(proofingIssues(host.current())).toHaveLength(0);
    expect(clock.pending()).toBe(0);
  });

  it('issues one set of requests across a double mount, not two', async () => {
    const host = fakeView(stateOf(['alpha teh']));
    const clock = manualSchedule();
    const { client, requests } = stubClient(flagFirstWord);
    const options = {
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    };

    const first = createProofingScheduler(options);
    first.start();
    first.destroy();
    const second = createProofingScheduler(options);
    second.start();

    while (clock.pending() > 0) {
      clock.run();
      await flush();
    }

    expect(requests).toHaveLength(1);
    expect(proofingIssues(host.current())).toHaveLength(1);
    second.destroy();
  });

  it('leaves a segment unchecked while a dictionary is loading and retries exactly once', async () => {
    const host = fakeView(stateOf(['alpha teh']));
    const clock = manualSchedule();
    const loading = Object.assign(new Error('loading'), { status: 503 });
    const { client, requests } = stubClient(() => Promise.reject(loading));

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
      retryMs: 2000,
    });

    scheduler.start();
    clock.run();
    await flush();
    expect(requests).toHaveLength(1);
    expect(proofingIssues(host.current())).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    expect(requests).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(10_000);
    await flush();
    expect(requests).toHaveLength(2);

    scheduler.noteEdit();
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    expect(requests).toHaveLength(3);
    scheduler.destroy();
  });

  it('does not re-ask about a segment the answer left out', async () => {
    const host = fakeView(stateOf(['alpha teh', 'beta recieve']));
    const clock = manualSchedule();
    const { client, requests } = stubClient((request) =>
      flagFirstWord(request).then((answer) => ({ ...answer, paragraphs: answer.paragraphs.slice(0, 1) })),
    );

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    });

    scheduler.start();
    for (let i = 0; i < 4; i += 1) {
      clock.run();
      await flush();
    }

    expect(requests).toHaveLength(1);
    scheduler.destroy();
  });

  it('costs one batch when a batch is rejected, not the tail of the note', async () => {
    const host = fakeView(stateOf(Array.from({ length: 120 }, (_unused, i) => `block ${String(i)} teh`)));
    const clock = manualSchedule();
    const rejected = Object.assign(new Error('too large'), { status: 413 });
    const { client, requests } = stubClient((request) =>
      request.paragraphs[0].id === 's50:0' ? Promise.reject(rejected) : flagFirstWord(request),
    );

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
      batchSize: 50,
    });

    scheduler.start();
    while (clock.pending() > 0) {
      clock.run();
      await flush();
    }

    expect(requests.map((request) => request.paragraphs[0].id)).toEqual([
      's0:0',
      's50:0',
      's50:0',
      's100:0',
    ]);
    expect(proofingIssues(host.current()).map((located) => located.issue.segmentId)).toContain('s100:0');
    scheduler.destroy();
  });

  it('stops asking once the note holds as many marks as it may', async () => {
    const words = Array.from({ length: 40 }, (_unused, i) => `w${String(i).padStart(3, '0')}`).join(' ');
    const host = fakeView(stateOf(Array.from({ length: 100 }, () => words)));
    const clock = manualSchedule();
    const { client, requests } = stubClient(flagEveryWord);

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
      batchSize: 10,
    });

    scheduler.start();
    while (clock.pending() > 0) {
      clock.run();
      await flush();
    }

    expect(getProofingState(host.current()).paused).toBe(true);
    expect(requests.length).toBeLessThan(10);
    expect(proofingIssues(host.current()).length).toBeLessThanOrEqual(MAX_ISSUES_PER_NOTE);
    scheduler.destroy();
  });

  it('asks about a segment once per text, however many ticks go by', async () => {
    const host = fakeView(stateOf(['alpha teh', 'beta recieve']));
    const clock = manualSchedule();
    const { client, requests } = stubClient(flagFirstWord);

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    });

    scheduler.start();
    while (clock.pending() > 0) {
      clock.run();
      await flush();
    }

    expect(requests).toHaveLength(1);
    scheduler.noteEdit();
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    expect(requests).toHaveLength(1);
    scheduler.destroy();
  });

  it('re-marks a word a correction removed and an undo brought back', async () => {
    const host = fakeView(stateOf(['teh cat']));
    const clock = manualSchedule();
    const { client } = stubClient(flagWords(new Set(['teh'])));

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    });

    scheduler.start();
    clock.run();
    await flush();
    expect(proofingIssues(host.current())).toHaveLength(1);

    host.edit((tr) => tr.replaceWith(2, 5, schema.text('the')));
    scheduler.noteEdit();
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    expect(proofingIssues(host.current())).toHaveLength(0);

    host.edit((tr) => tr.replaceWith(2, 5, schema.text('teh')));
    scheduler.noteEdit();
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    expect(proofingIssues(host.current()).map((located) => located.issue.text)).toEqual(['teh']);
    scheduler.destroy();
  });

  it('re-marks a word an undo brings back before the check of its accepted fix lands', async () => {
    const host = fakeView(stateOf(['teh cat']));
    const clock = manualSchedule();
    const { client, requests } = stubClient(flagWords(new Set(['teh'])));

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    });

    scheduler.start();
    clock.run();
    await flush();
    const [located] = proofingIssues(host.current());

    host.edit((tr) =>
      withProofingMeta(tr.replaceWith(2, 5, schema.text('the')), { type: 'resolve', issue: located.issue }),
    );
    expect(proofingIssues(host.current())).toHaveLength(0);
    scheduler.forgetDrawn(located.issue.segmentId);
    scheduler.noteEdit();
    await vi.advanceTimersByTimeAsync(100);

    host.edit((tr) => tr.replaceWith(2, 5, schema.text('teh')));
    scheduler.noteEdit();
    await vi.advanceTimersByTimeAsync(400);
    await flush();
    expect(proofingIssues(host.current()).map((entry) => entry.issue.text)).toEqual(['teh']);
    expect(requests).toHaveLength(1);
    scheduler.destroy();
  });

  describe('an accepted fix walked through history', () => {
    function mount() {
      const host = fakeView(
        EditorState.create({
          schema,
          doc: docOf([blockOf({ sid: 's0', spans: [text('teh cat')] })]),
          plugins: [editorHistory(), proofingPlugin()],
        }),
      );
      const clock = manualSchedule();
      const { client, requests } = stubClient(flagWords(new Set(['teh'])));
      const scheduler = createProofingScheduler({
        view: host.view,
        registry,
        noteId: 'note',
        languages: ['en-US'],
        client,
        schedule: clock.schedule,
      });
      host.onChange((state) => scheduler.noteEdit(getProofingState(state).droppedSegmentIds));
      const settle = async () => {
        await vi.advanceTimersByTimeAsync(400);
        await flush();
      };
      const words = () => proofingIssues(host.current()).map((located) => located.issue.text);
      const step = (command: typeof undo) => command(host.current(), host.view.dispatch);
      const accept = async () => {
        scheduler.start();
        clock.run();
        await flush();
        const [located] = proofingIssues(host.current());
        host.edit((tr) =>
          asOwnUndoStep(
            withProofingMeta(tr.replaceWith(located.from, located.to, schema.text('the')), {
              type: 'resolve',
              issue: located.issue,
            }),
          ),
        );
        scheduler.forgetDrawn(located.issue.segmentId);
        await settle();
        return located;
      };
      return { host, requests, scheduler, settle, words, step, accept };
    }

    it('keeps the mark off the fixed word when the fix is redone, and back on when it is undone', async () => {
      const { host, requests, scheduler, settle, words, step, accept } = mount();
      await accept();
      expect(words()).toEqual([]);

      step(undo);
      await settle();
      expect(words()).toEqual(['teh']);

      step(redo);
      expect(host.current().doc.textContent).toBe('the cat');
      expect(words()).toEqual([]);
      await settle();
      expect(words()).toEqual([]);
      expect(requests).toHaveLength(2);
      scheduler.destroy();
    });

    it('draws the mark again when the fix is redone and undone inside one debounce', async () => {
      const { host, scheduler, settle, words, step, accept } = mount();
      await accept();
      step(undo);
      await settle();
      expect(words()).toEqual(['teh']);

      step(redo);
      step(undo);
      expect(host.current().doc.textContent).toBe('teh cat');
      await settle();
      expect(words()).toEqual(['teh']);
      scheduler.destroy();
    });

    it('keeps the mark state right when the user types after each step', async () => {
      const { host, scheduler, settle, words, step, accept } = mount();
      const located = await accept();

      step(undo);
      await settle();
      expect(words()).toEqual(['teh']);

      step(redo);
      host.edit((tr) => tr.insertText('s', located.from + 7));
      await settle();
      expect(host.current().doc.textContent).toBe('the cats');
      expect(words()).toEqual([]);

      host.edit((tr) => tr.insertText('!', located.from + 8));
      step(undo);
      await settle();
      expect(words()).toEqual([]);
      scheduler.destroy();
    });
  });

  it('answers a state it has already seen from memory, without the network', async () => {
    const host = fakeView(stateOf(['teh cat']));
    const clock = manualSchedule();
    const { client, requests } = stubClient(flagWords(new Set(['teh'])));

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    });

    scheduler.start();
    clock.run();
    await flush();

    host.edit((tr) => tr.replaceWith(2, 5, schema.text('the')));
    scheduler.noteEdit();
    await vi.advanceTimersByTimeAsync(400);
    await flush();

    host.edit((tr) => tr.replaceWith(2, 5, schema.text('teh')));
    scheduler.noteEdit();
    await vi.advanceTimersByTimeAsync(400);
    await flush();

    expect(requests).toHaveLength(2);
    expect(proofingIssues(host.current())).toHaveLength(1);
    scheduler.destroy();
  });

  it('asks again about the segments naming a word whose list changed', async () => {
    const host = fakeView(stateOf(['Ordbanken is open', 'the cat sat']));
    const clock = manualSchedule();
    const flagged = new Set(['Ordbanken', 'teh']);
    const { client, requests } = stubClient(flagWords(flagged));

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    });

    scheduler.start();
    clock.run();
    await flush();
    expect(proofingIssues(host.current()).map((located) => located.issue.text)).toEqual(['Ordbanken']);

    flagged.delete('Ordbanken');
    scheduler.forgetWords(['ordbanken']);
    clock.run();
    await flush();

    expect(proofingIssues(host.current())).toHaveLength(0);
    expect(requests).toHaveLength(2);
    expect(requests[1].paragraphs.map((paragraph) => paragraph.text)).toEqual(['Ordbanken is open']);
    scheduler.destroy();
  });

  it('leaves everything alone when no word it can see has changed', async () => {
    const host = fakeView(stateOf(['teh cat']));
    const clock = manualSchedule();
    const { client, requests } = stubClient(flagWords(new Set(['teh'])));

    const scheduler = createProofingScheduler({
      view: host.view,
      registry,
      noteId: 'note',
      languages: ['en-US'],
      client,
      schedule: clock.schedule,
    });

    scheduler.start();
    clock.run();
    await flush();
    clock.run();
    await flush();
    expect(clock.pending()).toBe(0);

    scheduler.forgetWords([]);
    scheduler.forgetWords(['glycolysis']);
    expect(clock.pending()).toBe(0);
    expect(requests).toHaveLength(1);
    scheduler.destroy();
  });
});
