// @vitest-environment jsdom

/**
 * What a database block does to the note that is written. The rows are exercised through a real
 * session, its authority and the persist function, with only the network edge faked, so what is
 * asserted is the body a commit would carry.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { CommitNoteContentDto } from '@/api/types';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { createNoteSession, type NoteSession } from '../../edit/session';
import { createPersist } from '../../save/persist';
import { undo } from '../history';
import { block, span } from '../mapper/fixtures';
import type { EditorServices } from '../registry/types';
import { resolveServices } from '../view/nodeviews';
import { insertDatabaseInline } from './slash-insert';

const sessions: NoteSession[] = [];

beforeAll(() => {
  (document as Document & { elementFromPoint: () => Element | null }).elementFromPoint = () => null;
  Element.prototype.scrollIntoView = function scrollIntoView(): void {
    // no layout to scroll
  };
});

afterEach(() => {
  while (sessions.length > 0) void sessions.pop()!.close();
  document.body.replaceChildren();
});

function open() {
  const built = buildNoteEditState([block('Text', [span('')])]);
  if (!built.ok) throw new Error('fixture did not build');
  const mount = document.createElement('div');
  document.body.appendChild(mount);

  const bodies: CommitNoteContentDto[] = [];
  const persist = createPersist({
    fromDoc: built.mapper.fromDoc,
    commit: (_noteId, body) => {
      bodies.push(body);
      return Promise.resolve({ outcome: 'Applied', ver: body.baseVer + 1 });
    },
  });
  const session = createNoteSession({
    mount,
    noteId: 'note-1',
    sid: 'n0001',
    ver: 1,
    state: built.state,
    registry: built.registry,
    persist,
    // Nothing fires on its own: the test saves by flushing.
    autosave: { debounceMs: 60_000, maxWaitMs: 60_000 },
  });
  sessions.push(session);

  const services: EditorServices = resolveServices({
    databaseCreation: {
      creationAllowed: () => true,
      createInline: vi.fn(() => Promise.resolve('db-new')),
      createPage: vi.fn(() => Promise.resolve('note-new')),
    },
  });
  const insert = () =>
    insertDatabaseInline(session.view.state, (tr) => session.view.dispatch(tr), {
      services,
      currentState: () => session.view.state,
    });
  return { session, bodies, insert };
}

function databaseBlocks(bodies: readonly CommitNoteContentDto[]): unknown[] {
  return bodies.flatMap((body) =>
    (body.blocks as { type: string }[]).filter((saved) => saved.type === 'Database'),
  );
}

describe('a database inserted by the slash row', () => {
  it('is written as one Database block holding the id the create returned', async () => {
    const { session, bodies, insert } = open();
    await insert();

    const result = await session.flush();

    expect(result.status).toBe('saved');
    expect(bodies).toHaveLength(1);
    expect(databaseBlocks(bodies)).toEqual([
      expect.objectContaining({ type: 'Database', payload: expect.objectContaining({ databaseId: 'db-new' }) }),
    ]);
  });

  it('is not written when it was undone before the save', async () => {
    const { session, bodies, insert } = open();
    await insert();
    expect(session.view.state.doc.child(0).type.name).toBe('database');

    undo(session.view.state, session.view.dispatch);
    await session.flush();

    expect(session.view.state.doc.childCount).toBe(1);
    expect(session.view.state.doc.child(0).type.name).toBe('paragraph');
    expect(databaseBlocks(bodies)).toEqual([]);
  });
});
