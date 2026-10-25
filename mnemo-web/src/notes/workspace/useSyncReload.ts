import { useEffect, useRef } from 'react';

import type { SaveState } from '../authority/authority';
import { appliedIds, onSyncApplied, SyncKind } from '@/sync/applied';

/** States with nothing local the remote copy could overwrite. */
const CLEAN: ReadonlySet<SaveState> = new Set<SaveState>(['loaded', 'saved']);

/**
 * Reloads the open note when a sync run applied a newer copy of it.
 *
 * Only while nothing is unsaved. With local edits in flight the editor keeps them, and its next
 * save meets the version check like any other concurrent write.
 */
export function useSyncReload(noteId: string, saveState: SaveState, reload: () => void): void {
  const state = useRef(saveState);
  state.current = saveState;
  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useEffect(
    () =>
      onSyncApplied((event) => {
        const ids = appliedIds(event, SyncKind.Note);
        if (ids !== 'all' && !ids?.includes(noteId)) return;
        if (CLEAN.has(state.current)) reloadRef.current();
      }),
    [noteId],
  );
}
