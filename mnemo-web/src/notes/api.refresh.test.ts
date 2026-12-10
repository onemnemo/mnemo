// @vitest-environment jsdom

import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NoteDto } from '@/api/types';

import { noteKey, noteQueryOptions, onNotesImported, refreshNotesAfterImport, shareNote } from './api';

const realFetch = globalThis.fetch;

let client: QueryClient;
let served: Record<string, string>;

function noteDto(id: string, title: string): NoteDto {
  return { id, sid: `sid-${id}`, ver: 1, title, tags: [], content: '', blocks: [] } as unknown as NoteDto;
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  served = { n1: 'fresh one', n2: 'fresh two' };
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const id = String(input instanceof Request ? input.url : input).split('/').pop() ?? '';
    return new Response(JSON.stringify(noteDto(id, served[id] ?? '')), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
});

afterEach(() => {
  client.clear();
  globalThis.fetch = realFetch;
});

describe('refreshNotesAfterImport', () => {
  it('drops an unobserved note body and keeps and refetches an observed one', async () => {
    client.setQueryData(noteKey('n1'), noteDto('n1', 'stale one'));
    client.setQueryData(noteKey('n2'), noteDto('n2', 'stale two'));
    const observer = new QueryObserver(client, { ...noteQueryOptions('n2'), staleTime: Infinity });
    const stop = observer.subscribe(() => undefined);

    await refreshNotesAfterImport(client);

    expect(client.getQueryData(noteKey('n1'))).toBeUndefined();
    expect((client.getQueryData<NoteDto>(noteKey('n2')))?.title).toBe('fresh two');
    stop();
  });

  it('calls listeners after the refetch wrote its data', async () => {
    client.setQueryData(noteKey('n2'), noteDto('n2', 'stale two'));
    const stop = new QueryObserver(client, { ...noteQueryOptions('n2'), staleTime: Infinity }).subscribe(() => undefined);
    const seen: (string | undefined)[] = [];
    const off = onNotesImported(() => seen.push(client.getQueryData<NoteDto>(noteKey('n2'))?.title));

    await refreshNotesAfterImport(client);
    off();
    stop();

    expect(seen).toEqual(['fresh two']);
  });

  it('keeps notifying when one listener throws, and stops after unsubscribe', async () => {
    const failing = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const second = vi.fn();
    const offFirst = onNotesImported(() => {
      throw new Error('boom');
    });
    const offSecond = onNotesImported(second);

    await refreshNotesAfterImport(client);
    expect(second).toHaveBeenCalledTimes(1);

    offSecond();
    await refreshNotesAfterImport(client);
    offFirst();
    expect(second).toHaveBeenCalledTimes(1);
    failing.mockRestore();
  });
});

describe('shareNote', () => {
  const block = (text: string): Record<string, unknown> => ({ id: text, spans: [{ text }] });
  const note = (ver: number, title: string, texts: string[]): NoteDto =>
    ({ ...noteDto('n1', title), ver, tags: ['a'], blocks: texts.map(block) }) as unknown as NoteDto;

  it('takes the blocks of a new version as they are and keeps equal metadata', () => {
    const before = note(1, 'one', ['x', 'y']);
    const after = note(2, 'one', ['x', 'z']);
    const shared = shareNote(before, after) as NoteDto;
    expect(shared).toEqual(after);
    expect(shared.blocks).toBe(after.blocks);
    expect(shared.tags).toBe(before.tags);
  });

  it('keeps the blocks array when the version did not change', () => {
    const before = note(1, 'one', ['x', 'y']);
    const shared = shareNote(before, note(1, 'two', ['x', 'y'])) as NoteDto;
    expect(shared.title).toBe('two');
    expect(shared.blocks).toBe(before.blocks);
  });

  it('is used when a save writes the open note', () => {
    const stop = new QueryObserver(client, { ...noteQueryOptions('n1'), enabled: false }).subscribe(() => undefined);
    client.setQueryData(noteKey('n1'), note(1, 'one', ['x']));
    const saved = note(2, 'one', ['x']);
    client.setQueryData(noteKey('n1'), saved);
    expect(client.getQueryData<NoteDto>(noteKey('n1'))?.blocks).toBe(saved.blocks);
    stop();
  });
});
