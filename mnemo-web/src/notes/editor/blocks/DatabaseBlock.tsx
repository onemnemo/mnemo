import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs } from '@/components/ui/tabs';
import { tPlural } from '@/i18n/plural';
import { useT } from '@/i18n/useT';
import { FillingDatabaseContext } from '@/lib/scroller-context';
import { cn } from '@/lib/utils';

import type { DatabaseReadServices, DatabaseRowSummary, DatabaseSnapshot } from '../registry/types';

/** The rows a block draws. A database with more shows a line with the rest of the count. */
export const DATABASE_BLOCK_ROW_LIMIT = 50;

/** The one layout this build draws. Any other layout shows the Name column and a note. */
const TABLE_LAYOUT = 'table';

const BOARD_LAYOUT = 'board';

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

const MAX_TITLE = 200;

function DatabaseTitleField({
  title,
  onRename,
  autoFocus,
  onFocused,
}: {
  title: string;
  onRename: (title: string) => void;
  autoFocus?: boolean;
  onFocused?: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!autoFocus) return;
    // Leaves focus alone if the person moved on to another pane or dialog before the database loaded.
    const active = document.activeElement;
    const editor = field.current?.closest(".ProseMirror");
    if (!active || active === document.body || (editor && editor.contains(active))) field.current?.focus({ preventScroll: true });
    onFocused?.();
  }, [autoFocus, onFocused]);
  // The typed name stays shown until the saved title arrives, so the old one does not flash back.
  useEffect(() => setDraft(null), [title]);
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(null);
      return;
    }
    if (draft === null) return;
    if (draft.trim() === title.trim()) setDraft(null);
    else onRename(draft.trim());
  };
  return (
    <input
      ref={field}
      value={draft ?? title}
      maxLength={MAX_TITLE}
      aria-label={t('NotesEditor', 'DatabaseTitleField')}
      placeholder={t('NotesEditor', 'DatabaseUntitled')}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
      className="block h-8 w-full min-w-0 rounded-sm bg-transparent text-[20px] leading-8 font-semibold text-ink outline-none placeholder:text-ink-3"
    />
  );
}

/**
 * The title line, and the place the view tabs go. With no tabs the header is the title alone, and
 * a page database, whose note title is already the page title, has no header at all.
 */
export function DatabaseHeader({
  title,
  onRename,
  viewTabs,
  tools,
  focusTitle,
  onTitleFocused,
}: {
  /** Null for a page database. An empty string is an inline database nobody has named. */
  title: string | null;
  /** Makes the title a field. Called with the new name when it changes. */
  onRename?: (title: string) => void;
  /** Puts the caret in the title field when it appears, as for a database made a moment ago. */
  focusTitle?: boolean;
  onTitleFocused?: () => void;
  /** The view tab bar, drawn under the title. Absent until there are tabs to show. */
  viewTabs?: ReactNode;
  /** Controls at the right end of the tab bar. */
  tools?: ReactNode;
}) {
  const t = useT();
  if (title === null && viewTabs == null) return null;
  const untitled = title !== null && title.trim() === '';
  return (
    <div className={viewTabs != null ? 'mb-2.5' : 'mb-1.5'}>
      {title !== null && (
        onRename ? (
          <DatabaseTitleField title={title} onRename={onRename} autoFocus={focusTitle} onFocused={onTitleFocused} />
        ) : (
          <div className={cn('min-h-8 text-[20px] leading-8 font-semibold', untitled ? 'text-ink-3' : 'text-ink')}>
            {untitled ? t('NotesEditor', 'DatabaseUntitled') : title}
          </div>
        )
      )}
      {viewTabs != null && (
        <div data-slot="database-view-tabs" className="relative mt-1.5 flex items-center gap-2">
          {viewTabs}
          {tools != null && (
            <div className="flex shrink-0 items-center gap-0.5">
              {tools}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function RowsTable({
  rows,
  nameColumn,
  underBar,
}: {
  rows: readonly DatabaseRowSummary[];
  nameColumn: string;
  /** The view tab bar already draws a rule above the table, so the header row keeps only its own bottom line. */
  underBar: boolean;
}) {
  const t = useT();
  return (
    <table className="w-full border-collapse text-left text-[15px] leading-6">
      <thead>
        <tr>
          <th
            scope="col"
            className={cn('border-line px-1 py-1 text-[13px] leading-5 font-medium text-ink-3', underBar ? 'border-b' : 'border-y')}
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
 * A database inside a note: its title, a tab for each view, and a read-only table of the Name
 * column. This block is a window onto the database and writes nothing, so it renders the same in an
 * editable note, a read-only one and the peek.
 */
export function DatabaseBlock({
  services,
  databaseId,
  editable = false,
}: {
  services: DatabaseReadServices;
  databaseId: string;
  /** Whether the note is editable, read once when the block was made. */
  editable?: boolean;
}) {
  const View = services.View;
  const fills = useContext(FillingDatabaseContext) === databaseId;
  return (
    <div data-fills-page={fills ? '' : undefined}>
      {View ? <View databaseId={databaseId} editable={editable} /> : <DatabaseFallbackBlock services={services} databaseId={databaseId} />}
    </div>
  );
}

function DatabaseFallbackBlock({ services, databaseId }: { services: DatabaseReadServices; databaseId: string }) {
  const t = useT();
  const { load, retry } = useDatabaseLoad(services, databaseId);
  // Which view is shown is this block's own state and writes nothing.
  const [selectedViewId, setSelectedViewId] = useState<string | null>(null);
  const panelId = useId();

  if (load.phase === 'loading') {
    return (
      <div data-database-state="loading" role="status" aria-busy="true" aria-label={t('NotesEditor', 'DatabaseLoading')}>
        <Skeleton className="mb-3 h-6 w-40" />
        <Skeleton data-database-tabs-placeholder className="mb-2.5 h-9 w-56" />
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
  const views = database.views;
  const defaultViewName = (viewLayout: string): string =>
    t(
      'NotesEditor',
      viewLayout === TABLE_LAYOUT ? 'DatabaseViewTable' : viewLayout === BOARD_LAYOUT ? 'DatabaseViewBoard' : 'DatabaseViewUntitled',
    );
  const selected = views.find((view) => view.id === selectedViewId) ?? views[0];
  const layout = selected?.layout ?? '';
  const selectedLabel = selected && (selected.name.trim() === '' ? defaultViewName(selected.layout) : selected.name);
  const shown = load.rows.slice(0, DATABASE_BLOCK_ROW_LIMIT);
  const more = Math.max(0, load.total - shown.length);
  return (
    <div data-database-state="ready" data-database-layout={layout}>
      <DatabaseHeader
        title={database.placement === 'page' ? null : database.title}
        viewTabs={
          selected && (
            <Tabs
              label={t('NotesEditor', 'DatabaseViews')}
              value={selected.id}
              onChange={setSelectedViewId}
              panelId={panelId}
              variant="pill"
              items={views.map((view) => ({
                value: view.id,
                label: view.name.trim() === '' ? defaultViewName(view.layout) : view.name,
                icon: view.layout === TABLE_LAYOUT ? 'notes/table' : view.layout === BOARD_LAYOUT ? 'notes/database-board' : view.layout === 'list' ? 'list' : undefined,
              }))}
            />
          )
        }
      />
      <div {...(selected ? { role: 'tabpanel', id: panelId, 'aria-label': selectedLabel } : {})}>
        <RowsTable rows={shown} nameColumn={t('NotesEditor', 'DatabaseNameColumn')} underBar={selected !== undefined} />
        {more > 0 && (
          <p data-database-more className="pt-1.5 text-[13px] text-ink-3">
            {tPlural(t, 'NotesEditor', 'DatabaseMoreRows', more)}
          </p>
        )}
        {layout !== TABLE_LAYOUT && (
          <p data-database-layout-note className="pt-1.5 text-[13px] text-ink-3">
            {t('NotesEditor', 'DatabaseLayoutNote')}
          </p>
        )}
      </div>
    </div>
  );
}
