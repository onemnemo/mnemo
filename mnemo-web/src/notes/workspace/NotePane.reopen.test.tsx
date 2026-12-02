// @vitest-environment jsdom

import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NoteCommitResultDto, NoteDto } from '@/api/types';

import { noteKey, useNoteContentCommitter } from '../api';
import { block, span } from '../editor/mapper/fixtures';
import { serializeBlocks } from '../model/wire';
import { NotePane } from './NotePane';

// The real surface mounts an editor. These tests only need to see which document it was given.
vi.mock('./NoteSurface', () => ({
  NoteSurface: ({ state }: { state: { doc: { textContent: string } } }) => (
    <div data-testid="surface">{state.doc.textContent}</div>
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
let pendingSave: { resolve: (result: NoteCommitResultDto) => void } | null;
let reads: Record<string, number>;

function textBlocks(text: string): unknown[] {
  return serializeBlocks([block('Text', [span(text)])]);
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
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  commit = null;
  serverText = {};
  pendingRead = null;
  holdReads = false;
  pendingSave = null;
  reads = {};

  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (init?.method === 'PUT' && url.endsWith('/content')) {
      return new Promise<Response>((resolve) => {
        pendingSave = { resolve: (result) => resolve(json(result)) };
      });
    }
    const id = url.split('/').pop() ?? '';
    reads[id] = (reads[id] ?? 0) + 1;
    if (holdReads) {
      await new Promise<void>((resolve) => {
        pendingRead = { resolve };
      });
    }
    return json(noteDto(id, serverText[id] ?? '', 2));
  }) as typeof fetch;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  client.clear();
  globalThis.fetch = realFetch;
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
