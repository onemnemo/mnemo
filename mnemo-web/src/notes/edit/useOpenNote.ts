import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';

import { noteKey, useNoteQuery, useNoteSaving } from '../api';
import { createNoteAssetServices } from '../assets/services';
import type { EditorServices } from '../editor/registry/types';
import { parseBlocks } from '../model/wire';
import { buildNoteEditState, type NoteEditState } from './build-edit-state';
import { dropBuilt, readBuilt, writeBuilt } from './built-note-cache';
import { useNoteHeld, type NotePlace } from './note-places';

export interface OpenedNote {
  readonly services: Partial<EditorServices>;
  readonly legacyOnly: boolean;
  /** Null for a note that only has text from before the block editor. */
  readonly edit: NoteEditState | null;
}

/** Reads a note for editing and builds its document once per open. The editor is keyed by `openKey`, which a reload changes. */
export function useOpenNote(noteId: string, place: NotePlace) {
  const query = useNoteQuery(noteId);
  const note = query.data;
  const [reloadNonce, setReloadNonce] = useState(0);

  const latest = useRef(note);
  latest.current = note;

  const client = useQueryClient();
  const saving = useNoteSaving(noteId);
  // The peek also waits for itself, since the row it shows can be opened again before the last text is saved.
  const inPeek = useNoteHeld('peek', noteId);
  const onPage = useNoteHeld('page', noteId);
  const elsewhere = inPeek || (place === 'peek' && onPage);
  const openKey = `${noteId}:${String(reloadNonce)}`;
  const builtFor = useRef<string | null>(null);
  // Only before the document is built: the cached text may be older than a save on its way or a stale mark.
  // A note already on screen keeps its document through its own autosaves.
  const unbuilt = builtFor.current !== openKey;
  const invalidated = client.getQueryState(noteKey(noteId))?.isInvalidated === true;
  const behind = unbuilt && (saving || elsewhere || (invalidated && !query.isError));
  const refetch = query.refetch;
  const needsRead = unbuilt && invalidated && !saving && !elsewhere && !query.isFetching && !query.isError;
  useEffect(() => {
    if (needsRead) void refetch();
  }, [needsRead, refetch]);
  // A failed read keeps the old text in the cache. Opening from it would save that text over the host's.
  const failed = query.isError;

  // Current bytes come through a ref so a refetch after autosave does not rebuild the document under the caret.
  const loaded = useMemo((): OpenedNote | null => {
    const current = latest.current;
    if (!current || behind || failed) return null;
    builtFor.current = openKey;
    const cached = readBuilt(current.id, current.blocks, current.ver);
    if (cached) return { services: cached.services, legacyOnly: false, edit: cached.edit };
    const blocks = parseBlocks(current.blocks ?? []);
    const services = createNoteAssetServices(current.id);
    const legacyOnly = blocks.length === 0 && current.content.trim().length > 0;
    const edit = legacyOnly ? null : buildNoteEditState(blocks, services);
    if (edit?.ok && Array.isArray(current.blocks) && blocks.length > 0) {
      writeBuilt(current.id, { ver: current.ver, blocks: current.blocks, edit, services, weight: blocks.length });
    }
    return { services, legacyOnly, edit };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id, reloadNonce, behind, failed]);

  const remount = () => setReloadNonce((previous) => previous + 1);
  const reload = () => {
    void query.refetch().then(() => {
      // A reload rebuilds from the stored text, even when the read returns the same blocks.
      dropBuilt(noteId);
      remount();
    });
  };

  return { query, note, behind, loaded, openKey, remount, reload };
}
