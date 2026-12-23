import { useEffect } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { RowProperties } from '@/databases/row/RowProperties';
import { useT } from '@/i18n/useT';

import { holdNote } from '../edit/note-places';
import { useOpenNote } from '../edit/useOpenNote';
import { NoteColumn } from './NoteColumn';
import { NoteSurface } from './NoteSurface';
import { usePageFill } from './page-fill';

export function NotePane({ noteId }: { noteId: string }) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  // Held before the editor is up, so a side peek that has this note open lets go of it.
  useEffect(() => holdNote('page', noteId), [noteId]);
  const { query, note, behind, loaded, openKey, remount, reload } = useOpenNote(noteId, 'page');
  const fill = usePageFill(noteId, note);
  const filled = fill?.filled === true;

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

  return loaded.edit?.ok ? (
    <NoteSurface
      // The nonce in the key makes a reload a full remount because the session owns its document.
      key={openKey}
      noteId={note.id}
      sid={note.sid}
      ver={note.ver}
      state={loaded.edit.state}
      registry={loaded.edit.registry}
      mapper={loaded.edit.mapper}
      services={loaded.services}
      onReload={reload}
      onRefetch={() => query.refetch()}
      onRemount={remount}
      note={note}
      fill={fill}
    />
  ) : null;
}
