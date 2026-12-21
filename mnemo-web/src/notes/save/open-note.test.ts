import { describe, expect, it, vi } from 'vitest';

import { registerOpenNote, saveOpenNote } from './open-note';

describe('saving an open note from outside its editor', () => {
  it('saves every place the note is open in, and settles when one fails', async () => {
    const first = vi.fn(() => Promise.reject(new Error('offline')));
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
});
