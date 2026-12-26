// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { queryClient } from '@/app/query-client';
import { libraryItemsKey } from '@/library/keys';
import { useDuplicateDatabaseRow, useTrashDatabaseRows } from '@/databases/api';
import { useDeleteLibraryFolder } from '@/library/api';
import { useDeleteNote, useDuplicateNote } from '../api';
import { registerOpenNote } from './open-note';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function useActions() {
  const copy = useDuplicateNote();
  const remove = useDeleteNote();
  const folder = useDeleteLibraryFolder();
  const trash = useTrashDatabaseRows();
  const duplicate = useDuplicateDatabaseRow();
  return {
    pageCopy: () => copy.mutateAsync({ id: 'n', title: 'Copy' }),
    note: () => remove.mutateAsync('n'),
    folder: () => folder.mutateAsync('f'),
    rows: () => trash.mutateAsync({ databaseId: 'd', noteIds: ['n'] }),
    copy: () => duplicate.mutateAsync({ databaseId: 'd', noteId: 'n' }),
  };
}

function mount() {
  let verbs: ReturnType<typeof useActions> | undefined;
  function Probe() {
    verbs = useActions();
    return null;
  }
  const client = new QueryClient();
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
  act(() => root.unmount());
  if (!verbs) throw new Error('No action mounted');
  return verbs;
}

afterEach(() => {
  queryClient.clear();
  vi.unstubAllGlobals();
});

describe('writes that read the stored note', () => {
  it('saves descendants but leaves unrelated open notes alone', async () => {
    queryClient.setQueryData(libraryItemsKey, [
      { kind: 'note', id: 'child', parentNoteId: 'n' },
      { kind: 'note', id: 'other', parentNoteId: null },
    ]);
    const unrelated = vi.fn(async () => ({ status: 'conflict' as const, ver: 4 }));
    const child = vi.fn(async () => ({ status: 'saved' as const, ver: 3, stillDirty: false }));
    const close = [registerOpenNote('child', child), registerOpenNote('other', unrelated)];
    const fetch = vi.fn(async () => Response.json({ entries: [] }));
    vi.stubGlobal('fetch', fetch);
    try {
      await mount().note();
      expect(child).toHaveBeenCalledOnce();
      expect(unrelated).not.toHaveBeenCalled();
      expect(fetch).toHaveBeenCalledOnce();
    } finally {
      close.forEach((unregister) => unregister());
    }
  });

  it.each(['note', 'folder', 'rows', 'copy', 'pageCopy'] as const)('blocks %s when an open note conflicts', async (action) => {
    const fetch = vi.fn(async () => new Response(null, { status: 500 }));
    vi.stubGlobal('fetch', fetch);
    const save = vi.fn(async () => ({ status: 'conflict' as const, ver: 3 }));
    const unregister = registerOpenNote('n', save);
    try {
      const verbs = mount();
      await expect(verbs[action]()).rejects.toBeInstanceOf(Error);
      expect(save).toHaveBeenCalledOnce();
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });
});
