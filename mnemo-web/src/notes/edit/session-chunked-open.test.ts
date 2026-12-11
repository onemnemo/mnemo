// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';

import type { CommitOutcome, NoteSnapshot } from '../authority/authority';
import { scaleFixture } from '../editor/mapper/fixtures';
import { buildNoteEditState } from './build-edit-state';
import { createNoteSession, type NoteSession } from './session';

const CHUNK_THRESHOLD = 2000;
const BLOCK_COUNT = 2400;

let open: NoteSession | null = null;

afterEach(async () => {
  if (open) await open.close();
  open = null;
  document.body.replaceChildren();
});

function openLargeNote(windowing: boolean): { session: NoteSession; mount: HTMLElement; commits: NoteSnapshot[] } {
  const mount = document.createElement('div');
  document.body.appendChild(mount);

  const built = buildNoteEditState(scaleFixture(BLOCK_COUNT).blocks, undefined, { windowing });
  if (!built.ok) throw new Error('fixture failed to build');
  expect(built.state.doc.childCount).toBeGreaterThan(CHUNK_THRESHOLD);

  const commits: NoteSnapshot[] = [];
  const session = createNoteSession({
    mount,
    noteId: 'note-large',
    sid: 'n0001',
    ver: 7,
    state: built.state,
    registry: built.registry,
    persist: async (snapshot): Promise<CommitOutcome> => {
      commits.push(snapshot);
      return { status: 'applied', ver: snapshot.ver + 1 };
    },
    autosave: { debounceMs: 60_000, maxWaitMs: 60_000 },
  });
  open = session;

  expect(session.authority.status().saveState).toBe('loaded');

  return { session, mount, commits };
}

function nextFrame(): Promise<void> {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
}

const GENEROUS = { timeout: 20000 };

describe.each([
  { name: 'with every block live', windowing: false, firstChunk: 40 },
  { name: 'windowed', windowing: true, firstChunk: 120 },
])('opening a note past the chunk threshold, $name', ({ windowing, firstChunk }) => {
  it('leaves the view holding only the first chunk once the session is assembled', GENEROUS, () => {
    const h = openLargeNote(windowing);
    expect(h.session.view.state.doc.childCount).toBe(firstChunk);
  });

  it('runs the scheduled append at least once', GENEROUS, async () => {
    const h = openLargeNote(windowing);
    const atOpen = h.session.view.state.doc.childCount;

    await nextFrame();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(h.session.view.state.doc.childCount).toBeGreaterThan(atOpen);
  });

  it('finishes the document across further frames, and renders every block', GENEROUS, async () => {
    const h = openLargeNote(windowing);
    for (let i = 0; i < 20 && h.session.view.state.doc.childCount < BLOCK_COUNT; i += 1) {
      await nextFrame();
    }

    expect(h.session.view.state.doc.childCount).toBe(BLOCK_COUNT);
    const root = h.mount.querySelector('.ProseMirror');
    expect(root?.childElementCount).toBe(BLOCK_COUNT);
  });

  it('hands a save the whole document even while the load is still running', GENEROUS, async () => {
    const h = openLargeNote(windowing);
    expect(h.session.view.state.doc.childCount).toBe(firstChunk);

    expect(h.session.authority.snapshot().doc.childCount).toBe(BLOCK_COUNT);
    expect(h.session.view.state.doc.childCount).toBe(BLOCK_COUNT);
  });

  it('takes an edit dispatched before anything has touched the editor', GENEROUS, () => {
    const h = openLargeNote(windowing);
    expect(h.session.view.state.doc.childCount).toBe(firstChunk);

    h.session.view.dispatch(h.session.view.state.tr.insertText('x', 2));

    const saved = h.session.authority.snapshot();
    expect(saved.doc.childCount).toBe(BLOCK_COUNT);
    expect(saved.doc.child(0).textContent).toContain('x');
    expect(h.session.view.state.doc.childCount).toBe(BLOCK_COUNT);
  });
});
