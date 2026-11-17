// @vitest-environment jsdom

/**
 * Opening the cover picker from the note's own menu.
 */

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { NoteSummaryDto } from '@/api/types';

import { PaneActions } from './PaneActions';

vi.mock('@/i18n/useT', () => ({ useT: () => (_ns: string, key: string) => key }));
vi.mock('@/app/router', () => ({ navigate: vi.fn() }));
// Nothing here should reach the host: this is about the menu's shape alone.
vi.mock('@/api/client', () => ({
  apiFetch: () => Promise.reject(new Error('no requests from this test')),
  apiSend: () => Promise.reject(new Error('no requests from this test')),
}));
vi.mock('@/components/emoji/EmojiPickerPopover', () => ({
  EmojiPickerPopover: () => null,
}));
vi.mock('./NoteHeaderChrome', () => ({
  CoverPicker: ({ open }: { open?: boolean }) => <div data-testid="cover-picker" data-open={String(open)} />,
}));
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
vi.mock('../api', () => ({
  useDeleteNote: () => ({ mutateAsync: deleteNote }),
  useDuplicateNote: () => ({ mutateAsync: vi.fn() }),
  useUpdateNoteMetadata: () => ({ mutateAsync: vi.fn() }),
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
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

/** The menu's own rows and separators, in the order they are drawn. */
function openMenu(note: NoteSummaryDto = NOTE): Element[] {
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient()}>
          <PaneActions note={note} wordCount={1234} measureBandAspect={() => 1} />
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

it('opens the cover picker from the page menu', async () => {
  const rows = openMenu();
  const picker = () => document.querySelector("[data-testid=cover-picker]")?.getAttribute("data-open");
  expect(picker()).toBe("false");

  const row = rows.find((r) => (r.textContent ?? "").trim() === "AddCover") as HTMLElement | undefined;
  expect(row).toBeDefined();
  await act(async () => {
    row!.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  expect(picker()).toBe("true");
});
