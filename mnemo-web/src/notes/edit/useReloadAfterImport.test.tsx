// @vitest-environment jsdom

import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import type { NoteDto } from '@/api/types';
import { queryClient } from '@/app/query-client';

import { noteKey, refreshNotesAfterImport } from '../api';
import type { NoteStatus, SaveState } from '../authority/authority';
import { useReloadAfterImport } from './useReloadAfterImport';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
let onRemount: Mock<() => void>;

function statusOf(ver: number, dirty: boolean, saveState: SaveState): () => NoteStatus {
  return () => ({ noteId: 'n1', sid: 's', ver, rev: 0, saveState, dirty });
}

function Probe({ status }: { status: () => NoteStatus | null }) {
  useReloadAfterImport({ noteId: 'n1', status, onRemount: () => onRemount() });
  return null;
}

function mount(status: () => NoteStatus | null): void {
  act(() =>
    root.render(
      <StrictMode>
        <Probe status={status} />
      </StrictMode>,
    ),
  );
}

/** The open pane observes its note, so the import refetch writes the stored version. */
async function importLands(storedVer: number): Promise<void> {
  const observer = new QueryObserver(queryClient, {
    queryKey: noteKey('n1'),
    queryFn: async () => ({ id: 'n1', ver: storedVer }) as NoteDto,
    staleTime: Infinity,
  });
  const stop = observer.subscribe(() => undefined);
  await act(async () => {
    await refreshNotesAfterImport(queryClient);
  });
  stop();
}

beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
  onRemount = vi.fn<() => void>();
});

afterEach(() => {
  act(() => root.unmount());
  queryClient.clear();
});

describe('useReloadAfterImport', () => {
  it('remounts once when the stored version is newer and the session is clean', async () => {
    mount(statusOf(1, false, 'loaded'));
    await importLands(2);
    expect(onRemount).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['dirty', statusOf(1, true, 'dirty'), 2],
    ['saving', statusOf(1, false, 'saving'), 2],
    ['the same version', statusOf(2, false, 'loaded'), 2],
  ])('does not remount when %s', async (_name, status, storedVer) => {
    mount(status);
    await importLands(storedVer);
    expect(onRemount).not.toHaveBeenCalled();
  });

  it('does nothing after unmount', async () => {
    mount(statusOf(1, false, 'loaded'));
    act(() => root.unmount());
    root = createRoot(container);
    await importLands(2);
    expect(onRemount).not.toHaveBeenCalled();
  });
});
