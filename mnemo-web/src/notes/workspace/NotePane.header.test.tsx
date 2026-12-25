// @vitest-environment jsdom

// Header changes made faster than the host answers. Runs through the real page and its page bar.

import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { PageBar } from '@/components/shell/pagebar/PageBar';
import { useNotesQuery } from '../api';
import { clearBuilt } from '../edit/built-note-cache';
import { block, span } from '../editor/mapper/fixtures';
import { serializeBlocks } from '../model/wire';
import { NotePane } from './NotePane';

const chrome = vi.hoisted(() => ({
  onIcon: null as null | ((emoji: string) => void),
  onCover: null as null | ((next: { cover: string; coverCrop: null }) => void),
}));
vi.mock('./AddHeaderChrome', () => ({
  AddHeaderChrome: (props: { onIcon: typeof chrome.onIcon; onCover: typeof chrome.onCover }) => {
    chrome.onIcon = props.onIcon;
    chrome.onCover = props.onCover;
    return null;
  },
}));
vi.mock('../proofing/useProofing', () => ({
  useProofing: () => ({ active: false, paused: false, language: null, languages: [], actions: null, dropWord: () => {} }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
let client: QueryClient;
let stored: Record<string, unknown>;

const answer = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });

async function respond(url: string, init?: RequestInit): Promise<Response> {
  if (init?.method === 'PUT' && /\/notes\/n1\/(metadata|title)$/.test(url)) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    stored = { ...stored, ...(JSON.parse(String(init.body)) as object) };
    return new Response(null, { status: 204 });
  }
  if (/\/notes\/n1$/.test(url)) return answer({ ...stored, content: '', blocks: serializeBlocks([block('Text', [span('text')])]) });
  if (/\/notes$/.test(url)) return answer([stored]);
  if (/asset-sessions/.test(url)) return answer({ sessionId: 's1' });
  return answer([]);
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 5))));
}

// The sidebar keeps the list read while a page is open.
function Sidebar() {
  useNotesQuery();
  return null;
}

beforeEach(async () => {
  clearBuilt();
  stored = {
    id: 'n1', sid: 'n0001', ver: 1, title: 'Old', folderId: null, parentNoteId: null, order: 0, isFavorite: false,
    createdAt: '2026-01-01T00:00:00Z', modifiedAt: '2026-01-01T00:00:00Z', emoji: null, cover: null, coverCrop: null, tags: [],
  };
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => respond(String(url), init)));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <PageBar crumbs={[]} />
          <Sidebar />
          <NotePane noteId="n1" />
        </QueryClientProvider>
      </StrictMode>,
    ),
  );
  await settle();
});

afterEach(async () => {
  act(() => root.unmount());
  await settle();
  container.remove();
  client.clear();
  vi.unstubAllGlobals();
});

function retitle(title: string): void {
  const field = container.querySelector<HTMLElement>('h1[contenteditable]')!;
  act(() => {
    field.focus();
    field.textContent = title;
    field.blur();
  });
}

const star = () => act(() => container.querySelector<HTMLElement>('button[aria-label="Favourite"]')!.click());

it('keeps a new title when the star, the icon and the cover follow at once', async () => {
  retitle('New');
  star();
  act(() => chrome.onIcon!('🌙'));
  act(() => chrome.onCover!({ cover: 'swatch:blue', coverCrop: null }));
  await settle();

  expect(stored).toMatchObject({ title: 'New', isFavorite: true, emoji: '🌙', cover: 'swatch:blue' });
  expect(container.querySelector('h1')?.textContent).toBe('New');
});

it('keeps the star when a new title follows at once', async () => {
  star();
  retitle('New');
  await settle();

  expect(stored).toMatchObject({ title: 'New', isFavorite: true });
});
