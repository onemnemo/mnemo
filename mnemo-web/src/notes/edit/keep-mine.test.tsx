// @vitest-environment jsdom

// Keep mine saves the text on screen on top of the stored version, after a conflict stopped autosave.

import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { EditorView } from 'prosemirror-view';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useSettingsStore } from '@/settings/store';
import type { CommitOutcome, NoteSnapshot } from '../authority/authority';
import { defaultTextStyle, type Block } from '../model/types';
import { buildNoteEditState, type NoteEditState } from './build-edit-state';
import { useNoteSession } from './useNoteSession';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const block: Block = {
  id: 'id-0',
  sid: 's0000',
  type: 'Text',
  spans: [{ kind: 'text', text: 'hello', style: { ...defaultTextStyle } }],
  payload: { kind: 'empty' },
  meta: {},
  order: 0,
  children: null,
};

const probe: { view: EditorView | null; saveState: string; keepMine: () => Promise<unknown> } = {
  view: null,
  saveState: 'loading',
  keepMine: () => Promise.resolve(),
};

let built: Extract<NoteEditState, { ok: true }>;
let container: HTMLElement;
let root: Root;
let sent: NoteSnapshot[];
/** The version the store holds, which another writer has already moved past the editor's. */
let stored: number;

async function persist(snapshot: NoteSnapshot): Promise<CommitOutcome> {
  sent.push(snapshot);
  if (snapshot.ver !== stored) return { status: 'conflict', ver: stored };
  stored += 1;
  return { status: 'applied', ver: stored };
}

function Editor() {
  const { ref, saveState, view, keepMine } = useNoteSession({
    noteId: 'n',
    sid: 'n0001',
    ver: 7,
    state: built.state,
    registry: built.registry,
    persist,
    autosave: { debounceMs: 60_000, maxWaitMs: 60_000 },
  });
  probe.view = view;
  probe.saveState = saveState;
  probe.keepMine = keepMine;
  return <div ref={ref} />;
}

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 30; i += 1) await Promise.resolve();
  });
}

beforeEach(() => {
  const state = buildNoteEditState([block]);
  if (!state.ok) throw new Error('quarantined');
  built = state;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  sent = [];
  stored = 9;
  useSettingsStore.setState({ values: { 'Editor.AutoSave': false }, loaded: true });
  act(() =>
    root.render(
      <StrictMode>
        <Editor />
      </StrictMode>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useSettingsStore.setState({ values: {}, loaded: false });
});

describe('keeping my text over a newer stored version', () => {
  it('rebases on the stored version and saves the text as the newest', async () => {
    const view = probe.view!;
    act(() => {
      view.dispatch(view.state.tr.insertText('x', 2));
    });

    act(() => void probe.keepMine());
    await settle();

    expect(sent.map((snapshot) => snapshot.ver)).toEqual([7, 9]);
    expect(stored).toBe(10);
    expect(probe.saveState).toBe('saved');
    expect(probe.view?.state.doc.textContent).toBe('xhello');
  });
});
