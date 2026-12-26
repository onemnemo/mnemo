import { describe, expect, it, vi } from 'vitest';

import { registerOpenNote, saveOpenNote, saveOpenNotes } from './open-note';

describe('saving an open note from outside its editor', () => {
  it('saves every place the note is open in, and settles when one fails', async () => {
    const first = vi.fn((): Promise<void> => Promise.reject(new Error('offline')));
    const second = vi.fn(() => Promise.resolve());
    const stop = [registerOpenNote('n', first), registerOpenNote('n', second)];
    await saveOpenNote('n');
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);

    stop[0]();
    await saveOpenNote('n');
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 2]);

    stop[1]();
    await saveOpenNote('n');
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('refuses an incomplete save even when the previous revision reached the host', async () => {
    const unregister = registerOpenNote('partial', async () => ({ status: 'saved', ver: 3, stillDirty: true }));
    try {
      expect(await saveOpenNote('partial')).toBe(false);
    } finally {
      unregister();
    }
  });

  it('says when an edit could not be stored', async () => {
    const saved = registerOpenNote('a', async () => ({ status: 'saved', ver: 2, stillDirty: false }));
    expect(await saveOpenNotes()).toBe(true);
    const conflict = registerOpenNote('b', async () => ({ status: 'conflict', ver: 3 }));
    expect([await saveOpenNote('a'), await saveOpenNote('b'), await saveOpenNotes()]).toEqual([true, false, false]);
    saved();
    conflict();
  });
});
