import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { RowProperties } from '@/databases/row/RowProperties';
import { useT } from '@/i18n/useT';

import { noteKey, useNoteQuery, useNoteSaving } from '../api';
import { createNoteAssetServices } from '../assets/services';
import { parseBlocks } from '../model/wire';
import { buildNoteEditState } from '../edit/build-edit-state';
import { dropBuilt, readBuilt, writeBuilt } from '../edit/built-note-cache';
import { NoteColumn } from './NoteColumn';
import { NoteSurface } from './NoteSurface';
import { usePageFill } from './page-fill';

export function NotePane({ noteId }: { noteId: string }) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const query = useNoteQuery(noteId);
  const note = query.data;
  const fill = usePageFill(noteId, note);
  const filled = fill?.filled === true;

  const [reloadNonce, setReloadNonce] = useState(0);

  const latest = useRef(note);
  latest.current = note;

  const client = useQueryClient();
  const saving = useNoteSaving(noteId);
  const openKey = `${noteId}:${String(reloadNonce)}`;
  const builtFor = useRef<string | null>(null);
  // Only before the document is built: the cached text may be older than a save on its way or a stale mark.
  // A note already on screen keeps its document through its own autosaves.
  const unbuilt = builtFor.current !== openKey;
  const invalidated = client.getQueryState(noteKey(noteId))?.isInvalidated === true;
  const behind = unbuilt && (saving || (invalidated && !query.isError));
  const refetch = query.refetch;
  const needsRead = unbuilt && invalidated && !saving && !query.isFetching && !query.isError;
  useEffect(() => {
    if (needsRead) void refetch();
  }, [needsRead, refetch]);
  // A failed read keeps the old text in the cache. Opening from it would save that text over the host's.
  const failed = query.isError;

  // Current bytes come through a ref so a refetch after autosave does not rebuild the document under the caret.
  const loaded = useMemo(() => {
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

  if (query.isPending || behind) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <NoteColumn filled={filled} className="pt-9">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="mt-4 h-4 w-full" />
          <Skeleton className="mt-2 h-4 w-11/12" />
          <Skeleton className="mt-2 h-4 w-4/5" />
        </NoteColumn>
      </div>
    );
  }

  if (query.isError || !note) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <EmptyState
          className="mt-12"
          icon="common/triangle-alert"
          title={nt('LoadFailedTitle')}
          description={nt('LoadFailedDescription')}
          action={
            <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
              {nt('Retry')}
            </Button>
          }
        />
      </div>
    );
  }

  const title = note.title.trim() || nt('Untitled');
  // A row's values do not depend on its body, so they can still be read and edited here.
  const properties = note.databaseId ? (
    <div className="mt-3">
      <RowProperties databaseId={note.databaseId} noteId={noteId} editable />
    </div>
  ) : null;

  // Read-only so autosave cannot write over legacy content.
  if (!loaded || loaded.legacyOnly) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <NoteColumn filled={filled} className="pt-9">
          <h1 className="text-heading-2 font-semibold text-ink">{title}</h1>
          {properties}
          <p className="mt-6 whitespace-pre-wrap text-body-medium text-ink">{note.content}</p>
        </NoteColumn>
      </div>
    );
  }

  // Held intact so autosave cannot write over a note the schema cannot represent.
  if (loaded.edit && !loaded.edit.ok) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <NoteColumn filled={filled} className="pt-9">
          <h1 className="text-heading-2 font-semibold text-ink">{title}</h1>
          {properties}
          <EmptyState
            className="mt-10"
            icon="common/square-rounded-x"
            title={nt('QuarantineTitle')}
            description={nt('QuarantineDescription')}
          />
        </NoteColumn>
      </div>
    );
  }

  const reload = () => {
    void query.refetch().then(() => {
      // A reload rebuilds from the stored text, even when the read returns the same blocks.
      dropBuilt(note.id);
      setReloadNonce((previous) => previous + 1);
    });
  };

  return loaded.edit?.ok ? (
    <NoteSurface
      // The nonce in the key makes a reload a full remount because the session owns its document.
      key={`${note.id}:${String(reloadNonce)}`}
      noteId={note.id}
      sid={note.sid}
      ver={note.ver}
      state={loaded.edit.state}
      registry={loaded.edit.registry}
      mapper={loaded.edit.mapper}
      services={loaded.services}
      onReload={reload}
      onRefetch={() => query.refetch()}
      onRemount={() => setReloadNonce((n) => n + 1)}
      note={note}
      fill={fill}
    />
  ) : null;
}
