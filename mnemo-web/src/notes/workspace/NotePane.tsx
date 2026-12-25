import { useEffect } from 'react';

import { navigate } from '@/app/router';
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

function leaveNote(): void {
  navigate('notes', { replace: true });
}

export function NotePane({ noteId }: { noteId: string }) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  // Held before the editor is up so a side peek with this note open releases it.
  useEffect(() => holdNote('page', noteId), [noteId]);
  const { query, note, behind, loaded, openKey, gone, remount, reload, readAgain } = useOpenNote(noteId, 'page');
  // An open editor is kept because it can hold text that is not saved yet.
  const missing = gone && !loaded?.edit?.ok;
  useEffect(() => {
    if (missing) leaveNote();
  }, [missing]);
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

  if (missing) return null;

  if (!note || !loaded || (query.isError && !loaded.edit?.ok)) {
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
  // A row's values do not depend on its body and can still be read and edited here.
  const properties = note.databaseId ? (
    <div className="mt-3">
      <RowProperties databaseId={note.databaseId} noteId={noteId} editable />
    </div>
  ) : null;

  // Read-only so autosave cannot write over legacy content.
  if (loaded.legacyOnly) {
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
      onRefetch={readAgain}
      onRemount={remount}
      gone={gone}
      onGone={leaveNote}
      note={note}
      fill={fill}
    />
  ) : null;
}
