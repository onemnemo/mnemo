// @vitest-environment jsdom

// An open note whose background read fails. Runs through the real editor and the library notices.

import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { EditorView } from 'prosemirror-view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installLibrarySync } from '@/app/library-sync';
import { getPageOrigin } from '@/events/origin';
import { notifySubscribers, resetSubscribersForTests } from '@/events/subscribers';
import { EventType } from '@/events/types';
import { useSettingsStore } from '@/settings/store';
import { invalidateNote, notesKey } from '../api';
import { clearBuilt } from '../edit/built-note-cache';
import { block, span } from '../editor/mapper/fixtures';
import { serializeBlocks } from '../model/wire';
import { saveOpenNotes } from '../save/open-note';
import { NotesWorkspace } from './NotesWorkspace';

const mounted = vi.hoisted(() => ({ views: [] as unknown[] }));
vi.mock('../editor/view/mount', async (original) => {
  const real = await original<typeof import('../editor/view/mount')>();
  return {
    ...real,
    mountEditor: (options: Parameters<typeof real.mountEditor>[0]) => {
      const editor = real.mountEditor(options);
      mounted.views.push(editor.view);
      return editor;
    },
  };
});
vi.mock('../proofing/useProofing', () => ({
  useProofing: () => ({ active: false, paused: false, language: null, languages: [], actions: null, dropWord: () => {} }),
}));
// The export overlay imports pdf.js. jsdom lacks the canvas APIs it needs.
vi.mock('../pdf/NotePdfExportOverlay', () => ({ NotePdfExportOverlay: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
let client: QueryClient;
let off: () => void;
let trashed: boolean;
let readStatus: number;
let stored: { ver: number; text: string };

const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function summary() {
  return {
    id: 'n1', sid: 'n0001', ver: stored.ver, title: 'Granite', folderId: 'f1', parentNoteId: null, order: 0, isFavorite: false,
    createdAt: '2026-01-01T00:00:00Z', modifiedAt: '2026-01-01T00:00:00Z', emoji: null, cover: null, coverCrop: null, tags: [],
  };
}

function respond(url: string, init?: RequestInit): Response {
  if (/\/notes\/n1\/content/.test(url)) {
    if (trashed) return answer({ error: 'held' }, 404);
    stored = { ver: stored.ver + 1, text: String(init?.body) };
    return answer({ outcome: 'Applied', ver: stored.ver });
  }
  if (/\/notes\/n1\/trash-entry$/.test(url)) return answer({ entryId: 'e1' });
  if (/\/trash\/restore$/.test(url)) {
    trashed = false;
    return answer({ results: [], pendingCount: 0 });
  }
  if (/\/notes\/n1$/.test(url)) {
    if (trashed) return answer({}, 404);
    if (readStatus !== 200) return answer({}, readStatus);
    return answer({ ...summary(), content: '', blocks: serializeBlocks([block('Text', [span(stored.text)])]) });
  }
  if (/\/notes$/.test(url)) return answer(trashed ? [] : [summary()]);
  if (/asset-sessions/.test(url)) return answer({ sessionId: 's1' });
  return answer([]);
}

async function settle(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
}

const banner = () => container.querySelector('[data-testid="note-remote-banner"]')?.getAttribute('data-remote') ?? null;
const text = () => container.querySelector('.ProseMirror')?.textContent ?? null;
const button = (label: string) => [...container.querySelectorAll('button')].find((each) => each.textContent?.includes(label));

function type(added: string): void {
  const view = (mounted.views as EditorView[]).findLast((each) => !each.isDestroyed)!;
  act(() => view.dispatch(view.state.tr.insertText(added, 2)));
}

async function trashFolderElsewhere(): Promise<void> {
  trashed = true;
  act(() =>
    notifySubscribers({ type: EventType.LibraryChanged, data: { scope: 'library', origins: ['another-window'], unknown: false } }),
  );
  await settle();
}

beforeEach(async () => {
  mounted.views.length = 0;
  trashed = false;
  readStatus = 200;
  stored = { ver: 1, text: 'stored' };
  clearBuilt();
  useSettingsStore.setState({ values: { 'Editor.AutoSave': false }, loaded: true });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => respond(String(url), init)));
  window.location.hash = '#/notes/n1';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  off = installLibrarySync(client);
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <NotesWorkspace noteId="n1" />
        </QueryClientProvider>
      </StrictMode>,
    ),
  );
  await settle();
  expect(text()).toBe('stored');
});

afterEach(async () => {
  act(() => root.unmount());
  await settle();
  off();
  resetSubscribersForTests();
  container.remove();
  client.clear();
  vi.unstubAllGlobals();
  useSettingsStore.setState({ values: {}, loaded: false });
});

describe('an open note whose folder is trashed in another window', () => {
  it('keeps the unsaved text and offers to copy or restore', async () => {
    type('unsaved ');
    await trashFolderElsewhere();

    expect(banner()).toBe('deleted');
    expect(text()).toBe('unsaved stored');
    expect(button('NoteCopyText')).toBeDefined();
    expect(button('NoteRestoreFromTrash')).toBeDefined();
    expect(window.location.hash).toBe('#/notes/n1');
  });

  it('keeps them after a later write in this window reads the notes again', async () => {
    await trashFolderElsewhere();
    await act(async () => void (await client.invalidateQueries({ queryKey: notesKey })));
    await settle();

    expect(banner()).toBe('deleted');
    expect(text()).toBe('stored');
  });

  it('saves the text typed before it once the note is restored', async () => {
    type('unsaved ');
    await trashFolderElsewhere();
    act(() => button('NoteRestoreFromTrash')!.click());
    await settle();

    expect(banner()).toBeNull();
    expect(text()).toBe('unsaved stored');
    expect(stored.text).toContain('unsaved stored');
  });

  it('is found after the event stream reconnects', async () => {
    type('unsaved ');
    trashed = true;
    act(() => notifySubscribers({ type: EventType.Reconnected, data: null }));
    await settle();

    expect(banner()).toBe('deleted');
    expect(text()).toBe('unsaved stored');
  });
});

describe('a background read that fails', () => {
  it('keeps the editor when the host answers 500', async () => {
    type('unsaved ');
    readStatus = 500;
    await act(async () => void (await invalidateNote(client, 'n1')));
    await settle();

    expect(text()).toBe('unsaved stored');
    expect(container.textContent).not.toContain('LoadFailedTitle');
  });

  it('shows the banner over unsaved text when the answer is 404', async () => {
    type('unsaved ');
    trashed = true;
    await act(async () => void (await invalidateNote(client, 'n1')));
    await settle();

    expect(banner()).toBe('deleted');
    expect(text()).toBe('unsaved stored');
  });

  it('keeps the text when a newer version cannot be read, and reads it on the next notice', async () => {
    stored = { ver: 2, text: 'newer' };
    readStatus = 500;
    const notice = { type: EventType.NoteChanged, data: { noteId: 'n1', ver: 2, kind: 'content', origin: 'another-window' } };
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    act(() => notifySubscribers(notice));
    await settle();
    expect(text()).toBe('stored');

    readStatus = 200;
    act(() => notifySubscribers(notice));
    await settle();
    expect(text()).toBe('newer');
  });
});

it('leaves a note deleted in this window', async () => {
  type('unsaved ');
  await act(async () => void (await saveOpenNotes()));
  trashed = true;
  act(() =>
    notifySubscribers({ type: EventType.LibraryChanged, data: { scope: 'library', origins: [getPageOrigin()], unknown: false } }),
  );
  await act(async () => void (await client.invalidateQueries({ queryKey: notesKey })));
  await settle();

  expect(window.location.hash).toBe('#/notes');
});
