// @vitest-environment jsdom

import { StrictMode, act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NoteDto } from '@/api/types';

import { installLibrarySync } from '@/app/library-sync';
import { notifySubscribers } from '@/events/subscribers';
import { EventType } from '@/events/types';
import { noteKey, refreshNotesAfterImport } from '../api';
import { block, span } from '../editor/mapper/fixtures';
import { serializeBlocks } from '../model/wire';
import { NotePane } from './NotePane';

const surface = vi.hoisted(() => ({ mounts: 0, onRemount: null as null | (() => void) }));

// The real surface mounts an editor. These tests only need the document it was given.
vi.mock('./NoteSurface', () => ({
  NoteSurface: ({ state, onRemount }: { state: { doc: { textContent: string } }; onRemount: () => void }) => {
    surface.onRemount = onRemount;
    useEffect(() => {
      surface.mounts += 1;
    }, []);
    return <div data-testid="surface">{state.doc.textContent}</div>;
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const realFetch = globalThis.fetch;

let container: HTMLElement;
let root: Root;
let client: QueryClient;
let stopLibrarySync: () => void;
let serverText: Record<string, string>;
let serverVer: Record<string, number>;

function textBlocks(text: string): unknown[] {
  return serializeBlocks([block('Text', [span(text)])]);
}

function noteDto(id: string, text: string, ver: number): NoteDto {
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

function render(noteId: string): void {
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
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

function seed(id: string, text: string, ver = 1): void {
  serverText[id] = text;
  serverVer[id] = ver;
  client.setQueryData(noteKey(id), noteDto(id, text, ver));
}

/** Another window saves the note. The host has the new text and this page's cache has the old. */
function editedElsewhere(id: string, text: string): void {
  serverText[id] = text;
  serverVer[id] = (serverVer[id] ?? 1) + 1;
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  stopLibrarySync = installLibrarySync(client);
  serverText = {};
  serverVer = {};
  surface.mounts = 0;
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const id = url.split('/').pop() ?? '';
    return json(noteDto(id, serverText[id] ?? '', serverVer[id] ?? 1));
  }) as typeof fetch;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  stopLibrarySync();
  client.clear();
  globalThis.fetch = realFetch;
});

describe('reopening a note another window changed', () => {
  it.each([EventType.NoteChanged, EventType.Reconnected])('shows the text the other window saved after %s', async (type) => {
    seed('n1', 'old text');
    seed('n2', 'other');
    render('n2');
    await settle();

    editedElsewhere('n1', 'text from the other window');
    act(() => {
      notifySubscribers({
        type,
        data: type === EventType.NoteChanged ? { noteId: 'n1', ver: 2, kind: 'content', origin: 'other' } : {},
      });
    });
    render('n1');
    await settle();

    expect(shown()).toBe('text from the other window');
  });

  it('shows the imported text when a closed note is reopened after an import', async () => {
    seed('n1', 'old text');
    seed('n2', 'other');
    render('n1');
    await settle();
    render('n2');
    await settle();

    editedElsewhere('n1', 'imported text');
    await act(async () => {
      await refreshNotesAfterImport(client);
    });
    render('n1');
    await settle();

    expect(shown()).toBe('imported text');
  });

  it('remounts an open note on the imported text without reading it again', async () => {
    seed('n1', 'old text');
    render('n1');
    await settle();

    editedElsewhere('n1', 'imported text');
    await act(async () => {
      await refreshNotesAfterImport(client);
    });
    const reads = vi.mocked(globalThis.fetch).mock.calls.length;
    const mounts = surface.mounts;
    act(() => surface.onRemount!());
    await settle();

    expect(shown()).toBe('imported text');
    expect(surface.mounts).toBeGreaterThan(mounts);
    expect(vi.mocked(globalThis.fetch).mock.calls.length).toBe(reads);
  });

  it('reopening a cached note mounts once', async () => {
    seed('n1', 'same');
    seed('n2', 'other');
    render('n2');
    await settle();
    const before = surface.mounts;

    render('n1');
    await settle();

    expect(shown()).toBe('same');
    // StrictMode runs the surface's mount effect twice for one mount.
    expect(surface.mounts - before).toBe(2);
  });
});
