// @vitest-environment jsdom

// A clean idle editor takes a newer version and any other editor keeps its text. Runs through the real session
// under StrictMode.

import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { EditorView } from 'prosemirror-view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getPageOrigin } from '@/events/origin';
import { notifySubscribers, resetSubscribersForTests } from '@/events/subscribers';
import { EventType, type NoteChangedEventData } from '@/events/types';
import { useSettingsStore } from '@/settings/store';
import type { CommitOutcome, NoteSnapshot } from '../authority/authority';
import { defaultTextStyle, type Block } from '../model/types';
import { buildNoteEditState, type NoteEditState } from './build-edit-state';
import { useNoteLiveRefresh, type NoteLiveRefresh } from './useNoteLiveRefresh';
import { useNoteSession } from './useNoteSession';

const mocks = vi.hoisted(() => ({ storedVersion: vi.fn() }));

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  fetchStoredNoteVersion: mocks.storedVersion,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OPENED_AT = 7;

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
  live: NoteLiveRefresh | null;
}

const probe: Probe = { view: null, saveState: 'loading', live: null };

let built: Extract<NoteEditState, { ok: true }>;
let container: HTMLElement;
let root: Root;
let mounted: boolean;
let client: QueryClient;
let commits: NoteSnapshot[];
let outcome: (snapshot: NoteSnapshot) => CommitOutcome;
let remount: ReturnType<typeof vi.fn>;
let refetch: ReturnType<typeof vi.fn>;
let finishRefetch: () => void;
let focused: boolean;
let composing: boolean;

async function persist(snapshot: NoteSnapshot): Promise<CommitOutcome> {
  commits.push(snapshot);
  return outcome(snapshot);
}

function Editor({ noteId }: { noteId: string }) {
  const { ref, saveState, view, save, status } = useNoteSession({
    noteId,
    sid: 'n0001',
    ver: OPENED_AT,
    state: built.state,
    registry: built.registry,
    persist,
    // Autosave is delayed so any write here comes from the live refresh.
    autosave: { debounceMs: 60_000, maxWaitMs: 60_000 },
  });
  const live = useNoteLiveRefresh({
    noteId,
    status,
    save,
    activity: () => ({ focused, composing }),
    refetch: refetch as () => Promise<unknown>,
    remount: remount as () => void,
    gone: false,
    onGone: () => undefined,
  });

  probe.view = view;
  probe.saveState = saveState;
  probe.live = live;
  return <div ref={ref} />;
}

function render(noteId = 'note-1'): void {
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <Editor noteId={noteId} />
        </QueryClientProvider>
      </StrictMode>,
    ),
  );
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

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });
}

function hear(patch: Partial<NoteChangedEventData> = {}): void {
  act(() => {
    notifySubscribers({
      type: EventType.NoteChanged,
      data: { noteId: 'note-1', ver: OPENED_AT + 1, kind: 'content', origin: 'another-window', ...patch },
    });
  });
}

function hearLibrary(data: { origins: string[]; unknown: boolean }, scope = 'notes'): void {
  act(() => {
    notifySubscribers({ type: EventType.LibraryChanged, data: { scope, ...data } });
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
  client = new QueryClient();
  commits = [];
  outcome = (snapshot) => ({ status: 'applied', ver: snapshot.ver + 1 });
  remount = vi.fn();
  // Held open until a test finishes it so typing can happen during the fetch.
  refetch = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finishRefetch = resolve;
      }),
  );
  finishRefetch = () => undefined;
  focused = false;
  composing = false;
  mocks.storedVersion.mockReset();
  probe.view = null;
  probe.saveState = 'loading';
  probe.live = null;
  useSettingsStore.setState({ values: { 'Editor.AutoSave': false }, loaded: true });
});

afterEach(() => {
  unmount();
  container.remove();
  resetSubscribersForTests();
  useSettingsStore.setState({ values: {}, loaded: false });
});

describe('a note changed elsewhere while the editor is clean and idle', () => {
  it('fetches the stored note and rebuilds on it, once', async () => {
    render();

    hear();
    await settle();
    expect(remount).not.toHaveBeenCalled();
    finishRefetch();
    await settle();

    expect(refetch).toHaveBeenCalledTimes(1);
    expect(remount).toHaveBeenCalledTimes(1);
    expect(commits).toHaveLength(0);
  });

  it('does not start a second reload while one is in flight', async () => {
    render();

    hear();
    hear({ ver: OPENED_AT + 2 });
    await settle();
    finishRefetch();
    await settle();

    expect(refetch).toHaveBeenCalledTimes(1);
    expect(remount).toHaveBeenCalledTimes(1);
  });

  it('keeps what was typed while the fetch was out, and offers the newer version', async () => {
    render();

    hear();
    await settle();
    type('x');
    finishRefetch();
    await settle();

    expect(remount).not.toHaveBeenCalled();
    expect(probe.view?.state.doc.textContent).toBe('xhello');
    expect(probe.live?.remote).toBe('newer');
  });

  it('does not rebuild when the user focused the editor while the fetch was out', async () => {
    render();

    hear();
    await settle();
    focused = true;
    finishRefetch();
    await settle();

    expect(remount).not.toHaveBeenCalled();
    expect(probe.live?.remote).toBe('newer');
  });

  it('offers instead of fetching when the editor is focused or composing', async () => {
    render();
    focused = true;
    hear();
    await settle();
    expect(probe.live?.remote).toBe('newer');

    focused = false;
    composing = true;
    hear({ ver: OPENED_AT + 2 });
    await settle();

    expect(refetch).not.toHaveBeenCalled();
    expect(remount).not.toHaveBeenCalled();
  });

  it('takes the offered version on request, when nothing is unsaved', async () => {
    render();
    focused = true;
    hear();
    await settle();

    act(() => probe.live?.showNewer());
    await settle();
    finishRefetch();
    await settle();

    expect(remount).toHaveBeenCalledTimes(1);
  });

  it('keeps text typed while the offered version is being fetched and surfaces the conflict', async () => {
    outcome = () => ({ status: 'conflict', ver: OPENED_AT + 1 });
    render();
    focused = true;
    hear();
    await settle();

    act(() => probe.live?.showNewer());
    await settle();
    type('Draft ');
    finishRefetch();
    await settle();

    expect(remount).not.toHaveBeenCalled();
    expect(probe.view?.state.doc.textContent).toContain('Draft ');
    expect(commits).toHaveLength(1);
    expect(probe.saveState).toBe('version_conflict');
  });

  it('leaves the editor alone when a composition is open once the offered version arrives', async () => {
    render();
    focused = true;
    hear();
    await settle();

    act(() => probe.live?.showNewer());
    await settle();
    composing = true;
    finishRefetch();
    await settle();

    expect(remount).not.toHaveBeenCalled();
    expect(commits).toHaveLength(0);
    expect(probe.live?.remote).toBe('newer');
  });

  it('is not rebuilt for the echo of the version it holds, for its own change, or for another note', async () => {
    render();

    hear({ ver: OPENED_AT });
    hear({ origin: getPageOrigin() });
    hear({ noteId: 'note-2' });
    await settle();

    expect(refetch).not.toHaveBeenCalled();
    expect(probe.live?.remote).toBe('none');
  });

  it('refetches the note for a rename without rebuilding the document', async () => {
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    render();

    hear({ kind: 'metadata', ver: OPENED_AT });
    await settle();

    expect(remount).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['notes', 'note', 'note-1'] });
  });

  it('stops listening once the note is closed', async () => {
    render();
    unmount();

    hear();
    await settle();

    expect(refetch).not.toHaveBeenCalled();
  });
});

describe('a note changed elsewhere while the editor has unsaved text', () => {
  it('keeps the text, never rebuilds, and shows the note as changed somewhere else', async () => {
    outcome = (snapshot) => ({ status: 'conflict', ver: snapshot.ver + 1 });
    render();
    type('x');
    expect(probe.saveState).toBe('dirty');

    hear();
    await settle();

    expect(remount).not.toHaveBeenCalled();
    expect(refetch).not.toHaveBeenCalled();
    expect(probe.saveState).toBe('version_conflict');
    expect(probe.view?.state.doc.textContent).toBe('xhello');
  });

  it('asks for exactly one write, and not again once the conflict is showing', async () => {
    outcome = (snapshot) => ({ status: 'conflict', ver: snapshot.ver + 1 });
    render();
    type('x');

    hear();
    await settle();
    hear({ ver: OPENED_AT + 2 });
    await settle();

    expect(commits).toHaveLength(1);
  });

  it('does not treat the echo of its own save as news', async () => {
    render();
    type('x');

    hear({ ver: OPENED_AT + 1, origin: getPageOrigin() });
    await settle();

    expect(commits).toHaveLength(0);
  });
});

describe('a note deleted elsewhere', () => {
  it('turns the editor to the deleted state without touching the text', async () => {
    render();
    type('x');

    hear({ kind: 'deleted', ver: 0 });
    await settle();

    expect(probe.live?.remote).toBe('deleted');
    expect(probe.view?.state.doc.textContent).toBe('xhello');
    expect(commits).toHaveLength(0);
  });

  it('is found by checking the library when a folder or trash change named no note', async () => {
    mocks.storedVersion.mockResolvedValue(null);
    render();

    hearLibrary({ origins: ['another-window'], unknown: false });
    await settle();

    expect(mocks.storedVersion).toHaveBeenCalledTimes(1);
    expect(probe.live?.remote).toBe('deleted');
  });

  it('is found when a folder trashed in another window took the note with it', async () => {
    mocks.storedVersion.mockResolvedValue(null);
    render();

    hearLibrary({ origins: ['another-window'], unknown: false }, 'library');
    await settle();

    expect(mocks.storedVersion).toHaveBeenCalledTimes(1);
    expect(probe.live?.remote).toBe('deleted');
  });

  it('comes back when the library lists the note again', async () => {
    mocks.storedVersion.mockResolvedValueOnce(null).mockResolvedValueOnce(OPENED_AT);
    render();

    hearLibrary({ origins: [], unknown: true });
    await settle();
    hearLibrary({ origins: [], unknown: true });
    await settle();

    expect(probe.live?.remote).toBe('none');
  });
});

describe('rechecking the stored note', () => {
  it('skips a burst made only by this window and checks one with an unnamed writer', async () => {
    mocks.storedVersion.mockResolvedValue(OPENED_AT);
    render();

    hearLibrary({ origins: [getPageOrigin()], unknown: false });
    await settle();
    expect(mocks.storedVersion).not.toHaveBeenCalled();

    hearLibrary({ origins: [getPageOrigin()], unknown: true });
    await settle();
    expect(mocks.storedVersion).toHaveBeenCalledTimes(1);
  });

  it('reloads a clean editor when the library holds a newer version than it', async () => {
    mocks.storedVersion.mockResolvedValue(OPENED_AT + 3);
    render();

    hearLibrary({ origins: ['another-window'], unknown: false });
    await settle();
    finishRefetch();
    await settle();

    expect(remount).toHaveBeenCalledTimes(1);
  });

  it('checks again after the event stream reconnects, and keeps unsaved text', async () => {
    outcome = (snapshot) => ({ status: 'conflict', ver: snapshot.ver + 1 });
    mocks.storedVersion.mockResolvedValue(OPENED_AT + 3);
    render();
    type('x');

    act(() => notifySubscribers({ type: EventType.Reconnected, data: null }));
    await settle();

    expect(mocks.storedVersion).toHaveBeenCalledTimes(1);
    expect(remount).not.toHaveBeenCalled();
    expect(probe.saveState).toBe('version_conflict');
    expect(probe.view?.state.doc.textContent).toBe('xhello');
  });
});
