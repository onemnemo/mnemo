// @vitest-environment jsdom

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { NoteSummaryDto } from '@/api/types';

import { navigate } from '@/app/router';
import { modelOf } from '@/app/tabs/model';
import { useTabs } from '@/app/tabs/store';
import { toast } from '@/stores/toast';

import { registerOpenNote } from '../save/open-note';
import { PaneActions } from './PaneActions';

vi.mock('@/i18n/useT', () => ({ useT: () => (_ns: string, key: string) => (key.endsWith('_other') ? `${key}!` : key) }));
vi.mock('@/app/router', () => ({ navigate: vi.fn() }));
vi.mock('@/api/client', async (original) => ({
  ...(await original<object>()),
  apiFetch: () => Promise.reject(new Error('no requests from this test')),
  apiSend: () => Promise.reject(new Error('no requests from this test')),
}));
vi.mock('@/components/emoji/EmojiPickerPopover', () => ({
  EmojiPickerPopover: () => null,
}));
vi.mock('./CoverPicker', () => ({ CoverPicker: () => null }));
vi.mock('./useEditorMeasure', () => ({
  EDITOR_WIDTH_KEY: 'Editor.Width',
  useEditorMeasure: () => ({ value: 'Normal' }),
  useEditorWidthOptions: () => [{ value: 'Normal' }, { value: 'Wide' }],
}));
vi.mock('@/settings/store', () => ({
  useSettingsStore: (select: (state: { setValue: unknown }) => unknown) =>
    select({ setValue: () => {} }),
}));
vi.mock('@/trash/undo', () => ({ useUndoDelete: () => () => {} }));
const deleteNote = vi.hoisted(() => vi.fn());
const duplicateNote = vi.hoisted(() => vi.fn());
const rowVerbs = vi.hoisted(() => ({ trash: vi.fn(), duplicate: vi.fn() }));
vi.mock('@/databases/use-row-verbs', () => ({ useRowVerbs: () => rowVerbs }));
vi.mock('../api', () => ({
  useDeleteNote: () => ({ mutateAsync: deleteNote }),
  useDuplicateNote: () => ({ mutateAsync: duplicateNote }),
  useUpdateNoteMetadata: () => ({ mutateAsync: vi.fn() }),
  useRenameNote: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('../pdf/store', () => ({
  useNotePdf: (select: (state: { open: unknown }) => unknown) => select({ open: () => {} }),
}));
vi.mock('../transfer/store', () => ({
  useNoteTransfer: (select: (state: { open: unknown }) => unknown) => select({ open: () => {} }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOTE = {
  id: 'note-1',
  title: 'Anatomy',
  emoji: null,
  cover: null,
  coverCrop: null,
  isFavorite: false,
  modifiedAt: '2026-03-05T10:30:00Z',
} as unknown as NoteSummaryDto;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  deleteNote.mockReset();
  duplicateNote.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function openMenu(note: NoteSummaryDto = NOTE, onMenuOpen?: () => void): Element[] {
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient()}>
          <PaneActions note={note} wordCount={1234} onMenuOpen={onMenuOpen} measureBandAspect={() => 1} />
        </QueryClientProvider>
      </StrictMode>,
    ),
  );
  const trigger = container.querySelector<HTMLElement>('button[aria-label="NoteActions"]');
  act(() => {
    trigger!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  const menu = document.querySelector("[role='menu']");
  expect(menu, 'the menu did not open').not.toBeNull();
  return [...menu!.children];
}

function labelAt(rows: Element[], index: number): string {
  const row = rows[index];
  if (row?.getAttribute('role') === 'separator') return '<separator>';
  return (row?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

it('puts the language submenu with the width, between the same two separators', () => {
  const rows = openMenu();
  const width = rows.findIndex((_, index) => labelAt(rows, index) === 'EditorWidth');

  expect(width, 'the width submenu is gone').toBeGreaterThan(0);
  expect(labelAt(rows, width - 1)).toBe('<separator>');
  expect(labelAt(rows, width + 1)).toBe('SpellingLanguage');
  expect(labelAt(rows, width + 2)).toBe('<separator>');
});

it('takes the deleted note out of its tab before the delete is sent', async () => {
  const start = modelOf(['notes/before'], 0);
  const tab = start.tabs[0];
  useTabs.setState({
    ...start,
    tabs: [{ ...tab, history: ['notes/before', `notes/${NOTE.id}`], at: 1 }],
    ready: true,
  });
  let historyAtRequest: readonly string[] | undefined;
  deleteNote.mockImplementation(async () => {
    historyAtRequest = useTabs.getState().tabs[0].history;
    return null;
  });
  const rows = openMenu();
  const row = rows.find((_, index) => labelAt(rows, index) === 'DeleteNote') as HTMLElement;
  await act(async () => row.click());
  expect(historyAtRequest).toEqual(['notes/before']);
  expect(useTabs.getState().tabs[0].at).toBe(0);
});

it('returns to the note when the delete fails', async () => {
  deleteNote.mockRejectedValue(new Error('offline'));
  const rows = openMenu();
  const row = rows.find((_, index) => labelAt(rows, index) === 'DeleteNote') as HTMLElement;
  await act(async () => row.click());
  expect(navigate).toHaveBeenLastCalledWith('notes', NOTE.id);
});

it('deletes and duplicates a database row through its database', async () => {
  rowVerbs.trash.mockResolvedValue(true);
  rowVerbs.duplicate.mockResolvedValue({ noteId: 'copy-1' });
  const run = async (label: string) => {
    const rows = openMenu({ ...NOTE, databaseId: 'db' });
    await act(async () => (rows.find((_, index) => labelAt(rows, index) === label) as HTMLElement).click());
  };
  await run('DeleteNote');
  expect(rowVerbs.trash).toHaveBeenCalledWith('db', [NOTE.id]);
  expect(deleteNote).not.toHaveBeenCalled();
  await run('Duplicate');
  expect(navigate).toHaveBeenLastCalledWith('notes', 'copy-1');
});

it('shows the edit time and word count in the menu footer', () => {
  openMenu();
  const footer = document.querySelector("[data-testid='note-menu-footer']");
  expect(footer?.textContent).toContain('EditedFormat');
  expect(footer?.textContent).toContain('WordCount_other!');
});

it('asks for a fresh word count as the menu opens', () => {
  const onMenuOpen = vi.fn();
  openMenu(NOTE, onMenuOpen);
  expect(onMenuOpen).toHaveBeenCalledTimes(1);
});

it('shows the favourite star beside the menu, outlined until the note is a favourite', () => {
  openMenu();
  const star = container.querySelector<HTMLElement>('button[aria-label="Favourite"]');
  expect(star?.getAttribute('aria-pressed')).toBe('false');
  expect(star?.className).not.toContain('text-tone-amber');
});

it('fills the star in amber for a favourite note', () => {
  openMenu({ ...NOTE, isFavorite: true });
  const star = container.querySelector<HTMLElement>('button[aria-label="Favourite"]');
  expect(star?.getAttribute('aria-pressed')).toBe('true');
  expect(star?.className).toContain('text-tone-amber');
  expect(star?.title).toBe('Unfavourite');
});

it('switches the page of a database between the two widths, and hides the width submenu while it is filled', () => {
  const toggle = vi.fn();
  const draw = (filled: boolean | null) =>
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <PaneActions
            note={NOTE}
            wordCount={1}
            measureBandAspect={() => 1}
            fill={filled === null ? null : { databaseId: 'db', filled, toggle }}
          />
        </QueryClientProvider>,
      ),
    );
  const button = () => container.querySelector<HTMLButtonElement>('button[aria-label="FullWidth"]');
  const widthRow = () => [...document.querySelectorAll("[role^='menuitem']")].some((row) => row.textContent === 'EditorWidth');

  draw(null);
  expect(button()).toBeNull();
  draw(true);
  expect([button()!.getAttribute('aria-pressed'), button()!.title]).toEqual(['true', 'NoteWidth']);
  act(() => button()!.click());
  expect(toggle).toHaveBeenCalledOnce();

  act(() => {
    container.querySelector('button[aria-label="NoteActions"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  expect(widthRow()).toBe(false);
  draw(false);
  expect(widthRow()).toBe(true);
  expect(button()!.title).toBe('FullWidth');
});

it.each([['DeleteNote', deleteNote], ['Duplicate', duplicateNote]])(
  'stops %s and says so when the newest text could not be saved',
  async (label, request) => {
    const warning = vi.spyOn(toast, 'warning').mockReturnValue('');
    const unregister = registerOpenNote(NOTE.id, async () => ({ status: 'conflict', ver: 2 }));
    try {
      const rows = openMenu();
      const row = rows.find((_, index) => labelAt(rows, index) === label) as HTMLElement;
      await act(async () => row.click());

      expect(request).not.toHaveBeenCalled();
      expect(warning).toHaveBeenCalledWith('SaveLostTitle');
    } finally {
      unregister();
      warning.mockRestore();
    }
  },
);
