// @vitest-environment jsdom

import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NoteCommitResultDto, NoteDto } from '@/api/types';

import { noteKey, useNoteContentCommitter } from '../api';
import { clearBuilt } from '../edit/built-note-cache';
import { block, span } from '../editor/mapper/fixtures';
import { serializeBlocks } from '../model/wire';
import { NotePane } from './NotePane';

const builds = vi.hoisted(() => ({ count: 0 }));

vi.mock('../edit/build-edit-state', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../edit/build-edit-state')>();
  return {
    ...actual,
    buildNoteEditState: (...args: Parameters<typeof actual.buildNoteEditState>) => {
      builds.count += 1;
      return actual.buildNoteEditState(...args);
    },
  };
});

// The real surface mounts an editor. These tests only need to see which document it was given.
vi.mock('./NoteSurface', () => ({
  NoteSurface: ({ state, onReload }: { state: { doc: { textContent: string } }; onReload: () => void }) => (
    <div data-testid="surface">
      {state.doc.textContent}
      <button data-testid="reload" onClick={onReload} />
    </div>
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const realFetch = globalThis.fetch;

let container: HTMLElement;
let root: Root;
let client: QueryClient;
let commit: ReturnType<typeof useNoteContentCommitter> | null;
let serverText: Record<string, string>;
let pendingRead: { resolve: () => void } | null;
let holdReads: boolean;
let pendingSave: { resolve: (result: NoteCommitResultDto) => void; reject: () => void } | null;
let failReads: boolean;
let reads: Record<string, number>;
let serverVer: Record<string, number>;

const serialized = new Map<string, string>();

// One serialization per text, so two reads of the same text are equal by value as the host would send them.
function textBlocks(text: string): unknown[] {
  let json = serialized.get(text);
  if (json === undefined) {
    json = JSON.stringify(serializeBlocks([block('Text', [span(text)])]));
    serialized.set(text, json);
  }
  return JSON.parse(json) as unknown[];
}

function noteDto(id: string, text: string, ver = 1): NoteDto {
  return {
    id,
    sid: `sid-${id}`,
    ver,
    title: `Title ${id}`,
    folderId: null,
    parentNoteId: null,
    order: 0,
    isFavorite: false,
    createdAt: '2026-01-01T00:00:00Z',
    modifiedAt: '2026-01-02T00:00:00Z',
    emoji: null,
    cover: null,
    coverCrop: null,
    tags: [],
    content: text,
    blocks: textBlocks(text),
  };
}

function Probe() {
  commit = useNoteContentCommitter();
  return null;
}

function render(noteId: string): void {
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <Probe />
          <NotePane noteId={noteId} />
        </QueryClientProvider>
      </StrictMode>,
    ),
  );
}

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function shown(): string | null {
  return container.querySelector('[data-testid="surface"]')?.textContent ?? null;
}

function seed(id: string, text: string): void {
  serverText[id] = text;
  client.setQueryData(noteKey(id), noteDto(id, text));
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  commit = null;
  serverText = {};
  pendingRead = null;
  holdReads = false;
  failReads = false;
  pendingSave = null;
  reads = {};
  serverVer = {};
  builds.count = 0;
  clearBuilt();

  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (init?.method === 'PUT' && url.endsWith('/content')) {
      return new Promise<Response>((resolve, reject) => {
        pendingSave = { resolve: (result) => resolve(json(result)), reject: () => reject(new Error('offline')) };
      });
    }
    const id = url.split('/').pop() ?? '';
    reads[id] = (reads[id] ?? 0) + 1;
    if (failReads) return new Response('{}', { status: 500 });
    if (holdReads) {
      await new Promise<void>((resolve) => {
        pendingRead = { resolve };
      });
    }
    return json(noteDto(id, serverText[id] ?? '', serverVer[id] ?? 1));
  }) as typeof fetch;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  client.clear();
  globalThis.fetch = realFetch;
  clearBuilt();
});

describe('opening a note that was just left', () => {
  it('waits for the save still on its way instead of building from the text before it', async () => {
    seed('n1', 'before the edit');
    seed('n2', 'other');
    render('n2');
    await settle();

    // The surface for n1 closed and its last text is being saved.
    const saving = commit!('n1', { baseVer: 1, requestId: 'r1', blocks: textBlocks('after the edit') as never });
    render('n1');
    await settle();

    expect(shown()).toBeNull();

    await act(async () => {
      pendingSave?.resolve({ outcome: 'Applied', ver: 2 });
      await saving;
    });
    await settle();

    expect(shown()).toBe('after the edit');
  });

  it('keeps an open note mounted while its own autosave runs', async () => {
    seed('n1', 'typed');
    render('n1');
    await settle();
    expect(shown()).toBe('typed');

    const saving = commit!('n1', { baseVer: 1, requestId: 'r1', blocks: textBlocks('typed more') as never });
    await settle();

    expect(shown()).toBe('typed');

    await act(async () => {
      pendingSave?.resolve({ outcome: 'Applied', ver: 2 });
      await saving;
    });
    await settle();

    expect(shown()).toBe('typed');
  });

  it('waits for the read after a failed save marked the cached text stale', async () => {
    seed('n1', 'old text');
    seed('n2', 'other');
    render('n2');
    await settle();

    await client.invalidateQueries({ queryKey: noteKey('n1'), refetchType: 'none' });
    serverText.n1 = 'text from the host';
    holdReads = true;
    render('n1');
    await settle();

    expect(shown()).toBeNull();

    holdReads = false;
    await act(async () => {
      pendingRead?.resolve();
    });
    await settle();

    expect(shown()).toBe('text from the host');
    expect(reads.n1).toBe(1);
  });

  it('shows the cached text at once when nothing is stale or saving', async () => {
    seed('n1', 'cached');
    seed('n2', 'other');
    render('n2');
    await settle();

    render('n1');

    expect(shown()).toBe('cached');
    expect(reads.n1 ?? 0).toBe(0);
  });
});

describe('a save that ends badly while its note is being reopened', () => {
  async function reopenDuringSave(): Promise<{ saving: Promise<unknown> }> {
    seed('n1', 'before the edit');
    seed('n2', 'other');
    render('n2');
    await settle();
    const saving = commit!('n1', { baseVer: 1, requestId: 'r1', blocks: textBlocks('after the edit') as never });
    render('n1');
    await settle();
    expect(shown()).toBeNull();
    serverText.n1 = 'text from the host';
    return { saving };
  }

  it('reads the note again when the save fails', async () => {
    const { saving } = await reopenDuringSave();

    await act(async () => {
      pendingSave?.reject();
      await saving.catch(() => undefined);
    });
    await settle();

    expect(shown()).toBe('text from the host');
  });

  it('reads the note again when the save comes back stale', async () => {
    const { saving } = await reopenDuringSave();

    await act(async () => {
      pendingSave?.resolve({ outcome: 'Stale', ver: 2 });
      await saving;
    });
    await settle();

    expect(shown()).toBe('text from the host');
  });
});

describe('a read that fails after the cached text was marked stale', () => {
  it('opens the host text after a retry, not the old cache', async () => {
    seed('n1', 'old text');
    seed('n2', 'other');
    render('n2');
    await settle();
    await client.invalidateQueries({ queryKey: noteKey('n1'), refetchType: 'none' });
    failReads = true;
    render('n1');
    await settle();
    expect(shown()).toBeNull();
    expect(reads.n1).toBe(2);

    failReads = false;
    serverText.n1 = 'text from the host';
    const retry = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Retry'));
    act(() => retry?.click());
    await settle();

    expect(shown()).toBe('text from the host');
  });
});

function reload(): void {
  const button = container.querySelector<HTMLButtonElement>('[data-testid="reload"]');
  act(() => button?.click());
}

describe('the built editor state', () => {
  async function leaveAndReturn(id: string, other = 'n2'): Promise<void> {
    render(other);
    await settle();
    render(id);
    await settle();
  }

  it('is built once on a first open, in StrictMode, and not again on a return', async () => {
    seed('n1', 'one');
    seed('n2', 'two');
    render('n1');
    await settle();
    expect(builds.count).toBe(1);

    await leaveAndReturn('n1');

    expect(shown()).toBe('one');
    expect(builds.count).toBe(2);
  });

  it('is built again after a save changed the text', async () => {
    seed('n1', 'one');
    seed('n2', 'two');
    render('n1');
    await settle();
    render('n2');
    await settle();
    const before = builds.count;

    const saving = commit!('n1', { baseVer: 1, requestId: 'r1', blocks: textBlocks('one edited') as never });
    await act(async () => {
      pendingSave?.resolve({ outcome: 'Applied', ver: 2 });
      await saving;
    });
    render('n1');
    await settle();

    expect(shown()).toBe('one edited');
    expect(builds.count).toBe(before + 1);
  });

  it('is kept through a rename, a star or a tag, which leave the blocks alone', async () => {
    seed('n1', 'one');
    seed('n2', 'two');
    render('n1');
    await settle();
    render('n2');
    await settle();
    const before = builds.count;

    client.setQueryData<NoteDto>(noteKey('n1'), (previous) => (previous ? { ...previous, title: 'Renamed', isFavorite: true } : previous));
    render('n1');
    await settle();

    expect(shown()).toBe('one');
    expect(builds.count).toBe(before);
  });

  it('is kept when a fresh read returns the same text, and rebuilt when it returns other text', async () => {
    seed('n1', 'one');
    seed('n2', 'two');
    render('n1');
    await settle();
    render('n2');
    await settle();
    const before = builds.count;

    await client.invalidateQueries({ queryKey: noteKey('n1'), refetchType: 'none' });
    render('n1');
    await settle();
    expect(reads.n1).toBe(1);
    expect(shown()).toBe('one');
    expect(builds.count).toBe(before);

    render('n2');
    await settle();
    serverText.n1 = 'one from elsewhere';
    serverVer.n1 = 2;
    await client.invalidateQueries({ queryKey: noteKey('n1'), refetchType: 'none' });
    render('n1');
    await settle();

    expect(shown()).toBe('one from elsewhere');
    expect(builds.count).toBe(before + 1);
  });

  it('is built again on a deliberate reload even when the text is the same', async () => {
    seed('n1', 'one');
    render('n1');
    await settle();
    const before = builds.count;

    reload();
    await settle();

    expect(shown()).toBe('one');
    expect(builds.count).toBe(before + 1);
  });

  it('is not used for a note with no blocks', async () => {
    client.setQueryData(noteKey('n1'), { ...noteDto('n1', ''), blocks: null });
    seed('n2', 'two');
    render('n1');
    await settle();
    render('n2');
    await settle();
    const before = builds.count;

    render('n1');
    await settle();

    expect(builds.count).toBeGreaterThan(before);
  });
});
