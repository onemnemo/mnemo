// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CommitOutcome, NoteSnapshot } from '../authority/authority';
import { buildNoteEditState } from './build-edit-state';
import { createNoteSession, type NoteSession } from './session';
import { defaultTextStyle, type Block } from '../model/types';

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

const opened: NoteSession[] = [];

afterEach(async () => {
  // An open session still has a timer that focuses the note.
  await Promise.all(opened.splice(0).map((session) => session.close()));
  document.body.replaceChildren();
});

function harness(overrides: { commits?: NoteSnapshot[]; hold?: Promise<void> } = {}) {
  const mount = document.createElement('div');
  document.body.appendChild(mount);

  const built = buildNoteEditState(noteBlocks('hello'));
  if (!built.ok) throw new Error('quarantined');

  const commits = overrides.commits ?? [];
  const session = createNoteSession({
    mount,
    noteId: 'note-1',
    sid: 'n0001',
    ver: 7,
    state: built.state,
    registry: built.registry,
    persist: async (snapshot): Promise<CommitOutcome> => {
      commits.push(snapshot);
      if (overrides.hold) await overrides.hold;
      return { status: 'applied', ver: snapshot.ver + 1 };
    },
    autosave: { debounceMs: 60_000, maxWaitMs: 60_000 },
  });

  opened.push(session);
  return { mount, session, commits, type: (text: string) => typeInto(session, text) };
}

function typeInto(session: NoteSession, text: string): void {
  session.view.dispatch(session.view.state.tr.insertText(text, 2));
}

describe('the view dispatch', () => {
  it('reaches the document the authority owns', () => {
    const h = harness();
    h.type('x');
    expect(h.session.authority.snapshot().doc.textContent).toBe('xhello');
  });

  it('updates the view before it returns', () => {
    const h = harness();
    h.type('x');
    expect(h.session.view.state.doc.textContent).toBe('xhello');
    expect(h.mount.textContent).toContain('xhello');
  });

  it('counts a revision and marks the note dirty', () => {
    const h = harness();
    h.type('x');
    expect(h.session.authority.snapshot()).toMatchObject({ rev: 1, dirty: true });
  });

  it('counts one revision per dispatch, not per appended transaction', () => {
    const h = harness();
    h.type('a');
    h.type('b');
    expect(h.session.authority.snapshot().rev).toBe(2);
  });
});

describe('opening the note', () => {
  it('takes the keyboard after the first frame and not before', async () => {
    const h = harness();
    expect(h.session.view.hasFocus()).toBe(false);
    await vi.waitFor(() => expect(h.session.view.hasFocus()).toBe(true));
    expect(h.session.view.state.selection.empty).toBe(true);
    expect(h.session.view.state.selection.$from.parentOffset).toBe(0);
  });

  it('does not touch the view when closed before the deferred focus fires', async () => {
    const h = harness();
    const dispatch = vi.spyOn(h.session.view, 'dispatch');
    const focus = vi.spyOn(h.session.view, 'focus');
    const closing = h.session.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await closing;

    expect(focus).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not call the note edited for having been opened', () => {
    const h = harness();
    expect(h.session.authority.status().dirty).toBe(false);
  });
});

describe('flush', () => {
  it('saves what has not been saved and leaves the editor mounted', async () => {
    const h = harness();
    h.type('x');

    await h.session.flush();

    expect(h.commits).toHaveLength(1);
    expect(h.mount.querySelector('.ProseMirror')).not.toBeNull();
  });

  it('leaves the session usable', async () => {
    const h = harness();
    h.type('x');
    await h.session.flush();

    h.type('y');
    await h.session.flush();

    expect(h.commits).toHaveLength(2);
    expect(h.commits[1].doc.textContent).toBe('yxhello');
  });

  it('joins a close already under way instead of racing it', async () => {
    const h = harness();
    h.type('x');

    const [closed, flushed] = await Promise.all([h.session.close(), h.session.flush()]);

    expect(flushed).toEqual(closed);
    expect(h.commits).toHaveLength(1);
  });
});

describe('close', () => {
  it('saves what has not been saved', async () => {
    const h = harness();
    h.type('x');
    await h.session.close();
    expect(h.commits).toHaveLength(1);
    expect(h.commits[0].doc.textContent).toBe('xhello');
  });

  it('writes nothing when there is nothing to write', async () => {
    const h = harness();
    await h.session.close();
    expect(h.commits).toEqual([]);
  });

  it('joins a close already under way rather than starting a second one', async () => {
    const h = harness();
    h.type('x');
    const [first, second] = await Promise.all([h.session.close(), h.session.close()]);
    expect(first).toEqual(second);
    expect(h.commits).toHaveLength(1);
  });

  it('releases the editor', async () => {
    const h = harness();
    await h.session.close();
    expect(h.mount.querySelector('.ProseMirror')).toBeNull();
  });

  it('reports the last write, not the one it waited out', async () => {
    let landed!: () => void;
    const held = new Promise<void>((resolve) => {
      landed = resolve;
    });
    const commits: NoteSnapshot[] = [];
    const h = harness({ commits, hold: held });

    h.type('x');
    const flushed = h.session.flush();
    await Promise.resolve();
    await Promise.resolve();
    h.type('y');

    const closed = h.session.close();
    landed();
    const result = await closed;
    await flushed;

    expect(h.commits).toHaveLength(2);
    expect(h.commits[1].doc.textContent).toBe('yxhello');
    expect(result).toMatchObject({ status: 'saved', stillDirty: false });
  });

  it('releases the editor without waiting for the save to come back', async () => {
    let landed!: () => void;
    const held = new Promise<void>((resolve) => {
      landed = resolve;
    });
    const commits: NoteSnapshot[] = [];
    const h = harness({ commits, hold: held });

    h.type('x');
    const closed = h.session.close();
    await Promise.resolve();

    expect(h.mount.querySelector('.ProseMirror')).toBeNull();

    landed();
    await closed;
    expect(commits).toHaveLength(1);
    expect(commits[0].doc.textContent).toBe('xhello');
  });
});
