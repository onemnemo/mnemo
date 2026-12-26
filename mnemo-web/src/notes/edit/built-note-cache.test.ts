// @vitest-environment node
import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';

import { useSettingsStore } from '@/settings/store';
import { block, span } from '../editor/mapper/fixtures';
import { buildNoteEditState } from './build-edit-state';
import {
  MAX_BUILT_NOTES,
  MAX_BUILT_WEIGHT,
  clearBuilt,
  dropBuilt,
  dropBuiltWhenReadIsRemoved,
  readBuilt,
  writeBuilt,
  type BuiltNote,
} from './built-note-cache';

function built(blocks: readonly unknown[], ver = 1, weight = blocks.length): BuiltNote {
  const edit = buildNoteEditState([block('Text', [span('x')])]);
  if (!edit.ok) throw new Error('quarantined');
  return { ver, blocks, edit, services: {}, weight };
}

afterEach(clearBuilt);

describe('readBuilt', () => {
  it('rebuilds a cached editor if the windowing setting changes its mode', () => {
    const blocks = [{}];
    const previous = useSettingsStore.getState().values;
    try {
      useSettingsStore.setState({ values: { 'Notes.Windowing': 'auto' } });
      const entry = built(blocks);
      writeBuilt('a', entry);
      useSettingsStore.setState({ values: { 'Notes.Windowing': 'off' } });
      expect(readBuilt('a', blocks, 1)).toBe(entry);
      useSettingsStore.setState({ values: { 'Notes.Windowing': 'on' } });
      expect(readBuilt('a', blocks, 1) === undefined).toBe(true);
    } finally {
      useSettingsStore.setState({ values: previous });
    }
  });

  it('hits on the same blocks array and version', () => {
    const blocks = [{}];
    const entry = built(blocks, 3);
    writeBuilt('a', entry);
    expect(readBuilt('a', blocks, 3)).toBe(entry);
  });

  it('misses on an equal array that is not the same one', () => {
    writeBuilt('a', built([{}]));
    expect(readBuilt('a', [{}], 1)).toBeUndefined();
  });

  it('misses on another version', () => {
    const blocks = [{}];
    writeBuilt('a', built(blocks, 1));
    expect(readBuilt('a', blocks, 2)).toBeUndefined();
  });

  it('misses for a note that was never stored', () => {
    expect(readBuilt('a', [{}], 1)).toBeUndefined();
  });

  it('misses when the note has no blocks', () => {
    expect(readBuilt('a', null, 1)).toBeUndefined();
    expect(readBuilt('a', undefined, 1)).toBeUndefined();
  });
});

describe('writeBuilt', () => {
  it('replaces the entry for the same note', () => {
    const blocks = [{}];
    const next = built(blocks, 2);
    writeBuilt('a', built([{}], 1));
    writeBuilt('a', next);
    expect(readBuilt('a', blocks, 2)).toBe(next);
  });

  it('drops the least recently used entry past the entry cap', () => {
    const lists = Array.from({ length: MAX_BUILT_NOTES + 1 }, () => [{}]);
    lists.forEach((blocks, index) => writeBuilt(`n${String(index)}`, built(blocks)));
    expect(readBuilt('n0', lists[0], 1)).toBeUndefined();
    expect(readBuilt('n1', lists[1], 1)).toBeDefined();
  });

  it('counts a read as a use', () => {
    const lists = Array.from({ length: MAX_BUILT_NOTES }, () => [{}]);
    lists.forEach((blocks, index) => writeBuilt(`n${String(index)}`, built(blocks)));
    expect(readBuilt('n0', lists[0], 1)).toBeDefined();
    const extra = [{}];
    writeBuilt('extra', built(extra));
    expect(readBuilt('n0', lists[0], 1)).toBeDefined();
    expect(readBuilt('n1', lists[1], 1)).toBeUndefined();
  });

  it('drops old entries until the weight fits', () => {
    const heavy = [{}];
    const small = [{}];
    const other = [{}];
    writeBuilt('small', built(small, 1, 100));
    writeBuilt('other', built(other, 1, 100));
    writeBuilt('heavy', built(heavy, 1, MAX_BUILT_WEIGHT - 100));
    expect(readBuilt('small', small, 1)).toBeUndefined();
    expect(readBuilt('other', other, 1)).toBeDefined();
    expect(readBuilt('heavy', heavy, 1)).toBeDefined();
  });

  it('does not store a note heavier than the whole cap, and keeps what was there', () => {
    const small = [{}];
    const huge = [{}];
    writeBuilt('small', built(small, 1, 10));
    writeBuilt('huge', built(huge, 1, MAX_BUILT_WEIGHT + 1));
    expect(readBuilt('huge', huge, 1)).toBeUndefined();
    expect(readBuilt('small', small, 1)).toBeDefined();
  });
});

describe('dropBuilt and clearBuilt', () => {
  it('drops one note', () => {
    const a = [{}];
    const b = [{}];
    writeBuilt('a', built(a));
    writeBuilt('b', built(b));
    dropBuilt('a');
    expect(readBuilt('a', a, 1)).toBeUndefined();
    expect(readBuilt('b', b, 1)).toBeDefined();
  });

  it('clears everything', () => {
    const a = [{}];
    writeBuilt('a', built(a));
    clearBuilt();
    expect(readBuilt('a', a, 1)).toBeUndefined();
  });
});

describe('dropBuiltWhenReadIsRemoved', () => {
  it('drops a note when its read leaves the query cache', () => {
    const client = new QueryClient();
    const stop = dropBuiltWhenReadIsRemoved(client);
    const a = [{}];
    const b = [{}];
    client.setQueryData(['notes', 'note', 'a'], { id: 'a' });
    client.setQueryData(['notes', 'note', 'b'], { id: 'b' });
    writeBuilt('a', built(a));
    writeBuilt('b', built(b));

    const query = client.getQueryCache().find({ queryKey: ['notes', 'note', 'a'] });
    if (!query) throw new Error('query missing');
    client.getQueryCache().remove(query);

    expect(readBuilt('a', a, 1)).toBeUndefined();
    expect(readBuilt('b', b, 1)).toBeDefined();
    stop();
  });

  it('ignores other reads', () => {
    const client = new QueryClient();
    const stop = dropBuiltWhenReadIsRemoved(client);
    const a = [{}];
    client.setQueryData(['notes', 'list'], []);
    writeBuilt('a', built(a));

    const query = client.getQueryCache().find({ queryKey: ['notes', 'list'] });
    if (!query) throw new Error('query missing');
    client.getQueryCache().remove(query);

    expect(readBuilt('a', a, 1)).toBeDefined();
    stop();
  });
});
