// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { EditorView } from 'prosemirror-view';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { isAnythingDirty, resetShutdownForTests, runShutdown } from '@/app/shutdown';
import { useI18nStore } from '@/i18n/store';
import { useSettingsStore } from '@/settings/store';
import { useToastStore } from '@/stores/toast';
import type { CommitOutcome, NoteSnapshot } from '../authority/authority';
import { defaultTextStyle, type Block } from '../model/types';
import { saveOpenNote } from '../save/open-note';
import { useSaveShortcut } from '../save/useSaveShortcut';
import { buildNoteEditState, type NoteEditState } from './build-edit-state';
import { useNoteSession } from './useNoteSession';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function noteBlocks(text: string): Block[] {
  return [
    {
      id: 'id-0',
      sid: 's0000',
      type: 'Text',
      spans: [{ kind: 'text', text, style: { ...defaultTextStyle } }],
      payload: { kind: 'empty' },
      meta: {},
      order: 0,
      children: null,
    },
  ];
}

interface Probe {
  view: EditorView | null;
  saveState: string;
}

const probe: Probe = { view: null, saveState: 'loading' };

let built: Extract<NoteEditState, { ok: true }>;

function Editor({ noteId, persist }: { noteId: string; persist: (snapshot: NoteSnapshot) => Promise<CommitOutcome> }) {
  const { ref, saveState, view, save } = useNoteSession({
    noteId,
    sid: 'n0001',
    ver: 7,
    state: built.state,
    registry: built.registry,
    persist,
    autosave: { debounceMs: 60_000, maxWaitMs: 60_000 },
  });
  useSaveShortcut(save);

  probe.view = view;
  probe.saveState = saveState;
  return <div ref={ref} />;
}

let container: HTMLElement;
let root: Root;
let mounted: boolean;
let commits: NoteSnapshot[];
let gate: { promise: Promise<void>; open: () => void } | null;
let outcome: (snapshot: NoteSnapshot) => CommitOutcome;

async function persist(snapshot: NoteSnapshot): Promise<CommitOutcome> {
  commits.push(snapshot);
  if (gate) await gate.promise;
  return outcome(snapshot);
}

function openGate(): void {
  let open = (): void => undefined;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  gate = { promise, open };
}

function render(noteId = 'note-1'): void {
  act(() => root.render(<Editor noteId={noteId} persist={persist} />));
  mounted = true;
}

function unmount(): void {
  if (!mounted) return;
  mounted = false;
  act(() => root.unmount());
}

function type(text: string): void {
  const view = probe.view;
  if (!view) throw new Error('no view');
  act(() => {
    view.dispatch(view.state.tr.insertText(text, 2));
  });
}

function pressCtrlS(): void {
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'KeyS', key: 's', ctrlKey: true }),
    );
  });
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
}

beforeEach(() => {
  const state = buildNoteEditState(noteBlocks('hello'));
  if (!state.ok) throw new Error('quarantined');
  built = state;

  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mounted = false;
  commits = [];
  gate = null;
  outcome = (snapshot) => ({ status: 'applied', ver: snapshot.ver + 1 });
  probe.view = null;
  probe.saveState = 'loading';
  useSettingsStore.setState({ values: { 'Editor.AutoSave': false }, loaded: true });
  useToastStore.setState({ toasts: [] });
  useI18nStore.setState({
    bundle: {
      Notes: {
        SaveLostTitle: 'lost {0}',
        SaveLostIncompleteTitle: 'last lost {0}',
        SaveLostFailedDescription: 'open it again',
        Untitled: 'no title',
      },
    },
  });
  resetShutdownForTests();
});

afterEach(() => {
  unmount();
  container.remove();
  useSettingsStore.setState({ values: {}, loaded: false });
  useToastStore.setState({ toasts: [] });
  useI18nStore.setState({ bundle: {} });
  resetShutdownForTests();
});

describe('saving a note by hand', () => {
  it('writes what was typed', async () => {
    render();
    type('x');
    expect(commits).toHaveLength(0);

    pressCtrlS();
    await settle();

    expect(commits).toHaveLength(1);
    expect(commits[0].doc.textContent).toBe('xhello');
  });

  it('reports the note as saved afterwards, and as unsaved again on the next keystroke', async () => {
    render();
    type('x');
    expect(probe.saveState).toBe('dirty');

    pressCtrlS();
    await settle();
    expect(probe.saveState).toBe('saved');

    type('y');
    expect(probe.saveState).toBe('dirty');
  });

  it('does not say saved when the write failed', async () => {
    outcome = () => ({ status: 'failed', error: new Error('offline') });
    render();
    type('x');
    pressCtrlS();
    await settle();

    expect(probe.saveState).toBe('save_failed');
  });

  it('writes once for a burst of presses, not once per press', async () => {
    render();
    type('x');
    pressCtrlS();
    pressCtrlS();
    pressCtrlS();
    await settle();

    expect(commits).toHaveLength(1);
  });

  it('waits out a save already in flight rather than racing a second one against it', async () => {
    openGate();
    render();
    type('x');
    pressCtrlS();
    await settle();
    expect(commits).toHaveLength(1);
    expect(probe.saveState).toBe('saving');

    type('y');
    pressCtrlS();
    await settle();
    expect(commits).toHaveLength(1);

    gate?.open();
    gate = null;
    await settle();

    expect(commits).toHaveLength(2);
    expect(commits[1].doc.textContent).toBe('yxhello');
    expect(probe.saveState).toBe('saved');
  });

  it('does nothing on a note nobody has touched', async () => {
    render();
    pressCtrlS();
    await settle();

    expect(commits).toHaveLength(0);
    expect(probe.saveState).toBe('loaded');
  });

  it('saves anyway when autosave is on', async () => {
    useSettingsStore.setState({ values: { 'Editor.AutoSave': true }, loaded: true });
    render();
    type('x');
    pressCtrlS();
    await settle();

    expect(commits).toHaveLength(1);
  });
});

describe('leaving a note with unsaved work', () => {
  it('keeps shutdown waiting for a second edit when the page closed during a write', async () => {
    openGate();
    render();
    type('x');
    pressCtrlS();
    await settle();
    type('y');
    unmount();

    const ready = vi.fn();
    const shutdown = runShutdown().then(ready);
    await settle();
    const dirty = isAnythingDirty();
    const early = ready.mock.calls.length;
    gate?.open();
    gate = null;
    await shutdown;
    await settle();

    expect(early).toBe(0);
    expect(dirty).toBe(true);
    expect(commits.map((entry) => entry.doc.textContent)).toEqual(['xhello', 'yxhello']);
    expect(isAnythingDirty()).toBe(false);
  });

  it('saves an existing edit when autosave is enabled without further typing', async () => {
    vi.useFakeTimers();
    try {
      render();
      type('x');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(commits).toHaveLength(0);
      await act(async () => {
        useSettingsStore.setState({ values: { 'Editor.AutoSave': true } });
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(commits.map((entry) => entry.doc.textContent)).toEqual(['xhello']);
      expect(probe.saveState).toBe('saved');
    } finally {
      vi.useRealTimers();
    }
  });

  it('writes it on the way out, even with autosave off', async () => {
    render();
    type('x');
    expect(commits).toHaveLength(0);

    unmount();
    await settle();

    expect(commits).toHaveLength(1);
    expect(commits[0].doc.textContent).toBe('xhello');
  });

  it('writes it when the pane switches to another note', async () => {
    render('note-1');
    type('x');

    act(() => root.render(<Editor noteId="note-2" persist={persist} />));
    await settle();

    expect(commits.map((c) => c.noteId)).toEqual(['note-1']);
    expect(commits[0].doc.textContent).toBe('xhello');
  });

  it('lets a save asked for from outside wait for the closing write', async () => {
    openGate();
    render();
    type('x');
    unmount();
    const stored = vi.fn();
    void saveOpenNote('note-1').then(stored);
    await settle();
    expect(stored).not.toHaveBeenCalled();

    gate?.open();
    await settle();
    expect(stored).toHaveBeenCalledOnce();
    expect(commits).toHaveLength(1);
  });

  it('writes the keystroke typed during a save that was still in flight when the note closed', async () => {
    openGate();
    render();
    type('x');
    pressCtrlS();
    await settle();
    expect(commits).toHaveLength(1);

    type('y');
    unmount();

    gate?.open();
    gate = null;
    await settle();

    expect(commits).toHaveLength(2);
    expect(commits[0].doc.textContent).toBe('xhello');
    expect(commits[1].doc.textContent).toBe('yxhello');
  });
});

describe('closing the window with a note open', () => {
  it('writes what was typed while the closing save was in the air, rather than reporting it lost', async () => {
    openGate();
    render();
    type('x');

    const draining = runShutdown();
    await settle();
    expect(commits).toHaveLength(1);

    type('y');
    gate?.open();
    gate = null;
    await act(async () => {
      await draining;
    });

    expect(commits).toHaveLength(2);
    expect(commits[1].doc.textContent).toBe('yxhello');
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('reports the note as incomplete when more typing arrives during the second write', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal('fetch', fetchMock);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    openGate();
    const first = gate;
    render();
    type('x');

    const draining = runShutdown();
    await settle();
    type('y');
    openGate();
    first?.open();
    await settle();
    expect(commits).toHaveLength(2);

    type('z');
    gate?.open();
    gate = null;
    await act(async () => {
      await draining;
    });

    expect(commits).toHaveLength(2);
    expect(useToastStore.getState().toasts[0]).toMatchObject({ type: 'warning', title: 'last lost no title' });
    const report = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([url]) => url.endsWith('/app/save-lost'));
    expect(JSON.parse(report?.[1].body as string)).toEqual({ noteId: 'note-1', verdict: 'incomplete', trigger: 'shutdown' });
  });
});

describe('a note whose last write did not land', () => {
  it('says so, and does not fade, when the last write failed', async () => {
    outcome = () => ({ status: 'failed', error: new Error('offline') });
    render();
    type('x');
    unmount();
    await settle();

    const toasts = useToastStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({ type: 'warning', durationMs: 0 });
    expect(toasts[0].title).toBe('lost no title');
  });

  it('says nothing when the note saved cleanly', async () => {
    render();
    type('x');
    unmount();
    await settle();

    expect(commits).toHaveLength(1);
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });
});
