// @vitest-environment jsdom

import { undoDepth } from 'prosemirror-history';
import type { EditorState } from 'prosemirror-state';
import { afterEach, describe, expect, it } from 'vitest';

import type { CommitOutcome } from '../authority/authority';
import { block, scaleFixture, span } from '../editor/mapper/fixtures';
import type { Block } from '../model/types';
import { buildNoteEditState } from './build-edit-state';
import { clearBuilt, readBuilt, writeBuilt } from './built-note-cache';
import { createNoteSession, type NoteSession } from './session';

let open: NoteSession | null = null;

afterEach(async () => {
  if (open) await open.close();
  open = null;
  clearBuilt();
  document.body.replaceChildren();
});

function isPlain(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null || Array.isArray(value);
}

// Freezes plain data inside plugin state so an in-place write by a session throws instead of passing unseen.
function deepFreeze(value: unknown, seen = new Set<object>()): void {
  if (typeof value !== 'object' || value === null || seen.has(value) || !isPlain(value)) return;
  seen.add(value);
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child, seen);
}

function freezePluginState(state: EditorState): void {
  for (const plugin of state.plugins) deepFreeze(plugin.getState(state));
}

function pluginValues(state: EditorState): unknown[] {
  return state.plugins.map((plugin) => plugin.getState(state));
}

function note(): Block[] {
  return [
    block('Heading1', [span('Title')]),
    block('Text', [span('first paragraph')]),
    block('BulletList', [span('item one')]),
    block('NumberedList', [span('item two')]),
    block('Text', [span('last paragraph')]),
  ];
}

function sessionOn(state: EditorState, registry: Parameters<typeof createNoteSession>[0]['registry']): NoteSession {
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const session = createNoteSession({
    mount,
    noteId: 'note-1',
    sid: 'n0001',
    ver: 1,
    state,
    registry,
    persist: async (snapshot): Promise<CommitOutcome> => ({ status: 'applied', ver: snapshot.ver + 1 }),
    autosave: { debounceMs: 60_000, maxWaitMs: 60_000 },
  });
  open = session;
  return session;
}

async function closeOpen(): Promise<void> {
  const session = open;
  open = null;
  await session?.close();
  document.body.replaceChildren();
}

describe('a built state that is opened more than once', () => {
  it('is left exactly as it was by a session that typed into it and closed', async () => {
    const built = buildNoteEditState(note());
    if (!built.ok) throw new Error('quarantined');
    const { state, registry } = built;
    const before = { doc: state.doc, selection: state.selection, values: pluginValues(state) };
    freezePluginState(state);

    const first = sessionOn(state, registry);
    first.view.dispatch(first.view.state.tr.insertText('typed ', 3));
    first.view.dispatch(first.view.state.tr.insertText('more ', 3));
    expect(undoDepth(first.view.state)).toBeGreaterThan(0);
    await closeOpen();

    expect(state.doc).toBe(before.doc);
    expect(state.selection).toBe(before.selection);
    pluginValues(state).forEach((value, index) => expect(value).toBe(before.values[index]));
    expect(state.doc.textContent).not.toContain('typed');
  });

  it('opens again with the unedited document and empty history, find and block selection', async () => {
    const built = buildNoteEditState(note());
    if (!built.ok) throw new Error('quarantined');
    const { state, registry } = built;
    const original = state.doc.textContent;
    freezePluginState(state);

    const first = sessionOn(state, registry);
    first.view.dispatch(first.view.state.tr.insertText('typed ', 3));
    await closeOpen();

    const second = sessionOn(state, registry);
    expect(second.view.state.doc.textContent).toBe(original);
    expect(undoDepth(second.view.state)).toBe(0);
    expect(pluginValues(second.view.state).filter((value) => value !== undefined).length).toBe(
      pluginValues(state).filter((value) => value !== undefined).length,
    );
  });

  it('is shared by two sessions in a row on a note long enough to open in chunks', async () => {
    const fixture = scaleFixture(2400).blocks;
    const built = buildNoteEditState(fixture);
    if (!built.ok) throw new Error('quarantined');
    const { state, registry } = built;
    const size = state.doc.childCount;
    const before = { doc: state.doc, values: pluginValues(state) };
    freezePluginState(state);

    const first = sessionOn(state, registry);
    expect(first.view.state.doc.childCount).toBeLessThan(size);
    await closeOpen();
    const second = sessionOn(state, registry);
    expect(second.view.state.doc.childCount).toBeLessThan(size);
    await closeOpen();

    expect(state.doc).toBe(before.doc);
    pluginValues(state).forEach((value, index) => expect(value).toBe(before.values[index]));
  }, 30000);
});

describe('what the cache stores', () => {
  it('is the state the build returned, which no session has touched', async () => {
    const blocks: unknown[] = [{}];
    const built = buildNoteEditState(note());
    if (!built.ok) throw new Error('quarantined');
    writeBuilt('note-1', { ver: 1, blocks, edit: built, services: {}, weight: 5 });

    const session = sessionOn(built.state, built.registry);
    session.view.dispatch(session.view.state.tr.insertText('typed ', 3));
    await closeOpen();

    const hit = readBuilt('note-1', blocks, 1);
    expect(hit?.edit.state).toBe(built.state);
    expect(hit?.edit.state.doc.textContent).not.toContain('typed');
  });
});
