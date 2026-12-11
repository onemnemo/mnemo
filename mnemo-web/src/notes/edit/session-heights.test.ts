// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommitOutcome } from '../authority/authority';
import { defaultTextStyle, type Block } from '../model/types';
import { buildNoteEditState } from './build-edit-state';

const fake = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    enabled: { value: true },
    cache: {
      docChanged: () => calls.push('docChanged'),
      noteSaved: () => calls.push('noteSaved'),
      flush: () => {
        calls.push('flush');
        return Promise.resolve();
      },
      destroy: () => calls.push('destroy'),
    },
  };
});

vi.mock('../editor/heights/controller', () => ({
  attachHeightCache: vi.fn(() => fake.cache),
}));
vi.mock('../editor/heights/profile', () => ({
  heightCacheEnabled: () => fake.enabled.value,
}));

const { createNoteSession } = await import('./session');
const { attachHeightCache } = await import('../editor/heights/controller');

const blocks: Block[] = [
  {
    id: 'id-0',
    sid: 's0000',
    type: 'Text',
    spans: [{ kind: 'text', text: 'hello', style: { ...defaultTextStyle } }],
    payload: { kind: 'empty' },
    meta: {},
    order: 0,
    children: null,
  },
];

function open() {
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const built = buildNoteEditState(blocks);
  if (!built.ok) throw new Error('quarantined');
  return createNoteSession({
    mount,
    noteId: 'note-1',
    sid: 'n0001',
    ver: 1,
    state: built.state,
    registry: built.registry,
    persist: async (snapshot): Promise<CommitOutcome> => ({ status: 'applied', ver: snapshot.ver + 1 }),
    autosave: { debounceMs: 60_000, maxWaitMs: 60_000 },
  });
}

beforeEach(() => {
  fake.calls.length = 0;
  fake.enabled.value = true;
  vi.mocked(attachHeightCache).mockClear();
});

afterEach(() => {
  document.body.replaceChildren();
});

describe('the height cache in a session', () => {
  it('is not attached when it is off', async () => {
    fake.enabled.value = false;
    const session = open();
    expect(attachHeightCache).not.toHaveBeenCalled();
    await session.close();
  });

  it('is attached with the note, and told about edits', async () => {
    const session = open();
    expect(attachHeightCache).toHaveBeenCalledWith(expect.objectContaining({ noteId: 'note-1', expectedBlocks: 1 }));

    session.view.dispatch(session.view.state.tr.insertText('x', 2));
    expect(fake.calls).toContain('docChanged');
    await session.close();
  });

  it('is told when a save lands', async () => {
    const session = open();
    session.view.dispatch(session.view.state.tr.insertText('x', 2));
    await session.flush();
    expect(fake.calls).toContain('noteSaved');
    await session.close();
  });

  it('sends what it has, then is destroyed on close', async () => {
    const session = open();
    await session.close();

    const flushAt = fake.calls.indexOf('flush');
    expect(flushAt).toBeGreaterThanOrEqual(0);
    expect(fake.calls.indexOf('destroy')).toBeGreaterThan(flushAt);
  });
});
