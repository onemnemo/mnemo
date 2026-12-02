import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { tPlural } from '@/i18n/plural';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/utils';

import type { DatabaseReadServices, DatabaseRowSummary, DatabaseSnapshot } from '../registry/types';

/** The rows a block draws. A database with more shows a line with the rest of the count. */
export const DATABASE_BLOCK_ROW_LIMIT = 50;

/** The one layout this build draws. Any other layout shows the Name column and a note. */
const TABLE_LAYOUT = 'table';

type Load =
  | { readonly phase: 'loading' }
  | { readonly phase: 'missing' }
  | { readonly phase: 'error' }
  | {
      readonly phase: 'ready';
      readonly database: DatabaseSnapshot;
      readonly rows: readonly DatabaseRowSummary[];
      readonly total: number;
    };

/**
 * Reads the database and its first rows, and reads them again whenever the services say it may
 * have changed. A read that fails while rows are on screen keeps them; only a block with nothing
 * to show turns to the error line. The subscription is made once per database, so a re-render
 * never starts a read.
 */
function useDatabaseLoad(services: DatabaseReadServices, databaseId: string) {
  const [load, setLoad] = useState<Load>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const shownIds = useRef<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (databaseId === '') {
      setLoad({ phase: 'missing' });
      return undefined;
    }

    let live = true;
    let latest = 0;

    const read = (keepShown: boolean): void => {
      const ticket = ++latest;
      if (!keepShown) setLoad({ phase: 'loading' });
      Promise.all([
        services.get(databaseId),
        services.firstRows(databaseId, DATABASE_BLOCK_ROW_LIMIT),
      ]).then(
        ([database, page]) => {
          if (!live || ticket !== latest) return;
          shownIds.current = new Set(page.rows.map((row) => row.noteId));
          setLoad(
            database === null
              ? { phase: 'missing' }
              : { phase: 'ready', database, rows: page.rows, total: page.total },
          );
        },
        () => {
          if (!live || ticket !== latest) return;
          setLoad((shown) => (shown.phase === 'ready' ? shown : { phase: 'error' }));
        },
      );
    };

    read(false);
    const unsubscribe = services.subscribe(
      () => {
        read(true);
      },
      (noteId) => shownIds.current.has(noteId),
    );
    return () => {
      live = false;
      unsubscribe();
    };
  }, [services, databaseId, attempt]);

  return { load, retry: () => setAttempt((count) => count + 1) };
}

/**
 * The title line, and the place the view tabs go. With no tabs the header is the title alone, and
 * a page database, whose note title is already the page title, has no header at all.
 */
export function DatabaseHeader({
  title,
  viewTabs,
}: {
  /** Null for a page database. An empty string is an inline database nobody has named. */
  title: string | null;
  /** The view tab bar, drawn under the title. Absent until there are tabs to show. */
  viewTabs?: ReactNode;
}) {
  const t = useT();
  if (title === null && viewTabs == null) return null;
  const untitled = title !== null && title.trim() === '';
  return (
    <div className="mb-1.5">
      {title !== null && (
        <div className={cn('min-h-7 text-[17px] leading-7 font-semibold', untitled ? 'text-ink-3' : 'text-ink')}>
          {untitled ? t('NotesEditor', 'DatabaseUntitled') : title}
        </div>
      )}
      {viewTabs != null && <div data-slot="database-view-tabs">{viewTabs}</div>}
    </div>
  );
}

function RowsTable({ rows, nameColumn }: { rows: readonly DatabaseRowSummary[]; nameColumn: string }) {
  const t = useT();
  return (
    <table className="w-full border-collapse text-left text-[15px] leading-6">
      <thead>
        <tr>
          <th
            scope="col"
            className="border-y border-line px-1 py-1 text-[13px] leading-5 font-medium text-ink-3"
          >
            {nameColumn}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.noteId}>
            <td className="border-b border-line px-1 py-[5px] text-ink">
              {row.title.trim() === '' ? (
                <span className="text-ink-3">{t('NotesEditor', 'DatabaseRowUntitled')}</span>
              ) : (
                row.title
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * A database inside a note: its title, a slot for the view tabs, and a read-only table of the Name
 * column. This block is a window onto the database and writes nothing, so it renders the same in an
 * editable note, a read-only one and the peek.
 */
export function DatabaseBlock({
  services,
  databaseId,
  viewTabs,
}: {
  services: DatabaseReadServices;
  databaseId: string;
  viewTabs?: ReactNode;
}) {
  const t = useT();
  const { load, retry } = useDatabaseLoad(services, databaseId);

  if (load.phase === 'loading') {
    return (
      <div data-database-state="loading" role="status" aria-busy="true" aria-label={t('NotesEditor', 'DatabaseLoading')}>
        <Skeleton className="mb-2 h-5 w-40" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="mt-1.5 h-6 w-full" />
        <Skeleton className="mt-1.5 h-6 w-full" />
      </div>
    );
  }

  if (load.phase === 'missing') {
    return (
      <p data-database-state="missing" className="py-2 text-[13px] text-ink-3">
        {t('NotesEditor', 'DatabaseMissing')}
      </p>
    );
  }

  if (load.phase === 'error') {
    return (
      <div data-database-state="error" className="flex items-center gap-3 py-1">
        <p className="text-[13px] text-ink-3">{t('NotesEditor', 'DatabaseLoadFailed')}</p>
        <Button size="sm" variant="outline" onClick={retry}>
          {t('NotesEditor', 'DatabaseRetry')}
        </Button>
      </div>
    );
  }

  const { database } = load;
  const shown = load.rows.slice(0, DATABASE_BLOCK_ROW_LIMIT);
  const more = Math.max(0, load.total - shown.length);
  return (
    <div data-database-state="ready" data-database-layout={database.layout}>
      <DatabaseHeader title={database.placement === 'page' ? null : database.title} viewTabs={viewTabs} />
      <RowsTable rows={shown} nameColumn={t('NotesEditor', 'DatabaseNameColumn')} />
      {more > 0 && (
        <p data-database-more className="pt-1.5 text-[13px] text-ink-3">
          {tPlural(t, 'NotesEditor', 'DatabaseMoreRows', more)}
        </p>
      )}
      {database.layout !== TABLE_LAYOUT && (
        <p data-database-layout-note className="pt-1.5 text-[13px] text-ink-3">
          {t('NotesEditor', 'DatabaseLayoutNote')}
        </p>
      )}
    </div>
  );
}
