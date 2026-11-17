import { useDeferredValue, useMemo, useRef, useState } from 'react';

import type { IconName } from '@/components/icon/icon-registry';
import { ModuleHomePage, ModuleHomeSection } from '@/components/module-home/ModuleHomePage';
import { ModuleHomeHeader } from '@/components/module-home/ModuleHomeHeader';
import { ModuleHomeToolbar } from '@/components/module-home/ModuleHomeToolbar';
import { useNewPage } from '@/components/shell/useNewPage';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { tPlural } from '@/i18n/plural';
import { useT } from '@/i18n/useT';
import { useCreateLibraryFolder, useLibraryData } from '@/library/api';
import { openImport } from '@/library/transfer';
import { foldersForFilter } from '@/library/tree-model';
import { toast } from '@/stores/toast';

import { useNotesQuery } from '../api';
import { OverviewRecent } from './OverviewRecent';
import { OverviewTable } from './OverviewTable';
import {
  OVERVIEW_SORTS,
  buildOverviewRows,
  filterAndSort,
  recentRows,
  type OverviewSort,
} from './overview-model';

const RECENT_COUNT = 3;
const SORT_ICONS: Record<OverviewSort, IconName> = { edited: 'clock', name: 'type' };
const SORT_KEYS: Record<OverviewSort, string> = { edited: 'OverviewSortEdited', name: 'OverviewSortName' };
const SKELETON_ROWS = 8;

/** What `#/notes` shows with no page open. */
export function NotesOverview() {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);

  const notesQuery = useNotesQuery();
  const { folders, items } = useLibraryData();
  const createFolder = useCreateLibraryFolder();
  const newPage = useNewPage();

  const scrollRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<OverviewSort>('edited');
  const [creating, setCreating] = useState(false);
  const deferredSearch = useDeferredValue(search);

  const untitled = nt('Untitled');
  const rows = useMemo(
    () => buildOverviewRows(notesQuery.data ?? [], folders, untitled),
    [notesQuery.data, folders, untitled],
  );
  const shown = useMemo(() => filterAndSort(rows, deferredSearch, sort), [rows, deferredSearch, sort]);
  const recents = useMemo(() => recentRows(rows, RECENT_COUNT), [rows]);
  const now = Date.now();
  const folderCount = useMemo(() => foldersForFilter(folders, items, 'note').length, [folders, items]);
  const totals = notesQuery.isPending
    ? null
    : [
        tPlural(t, 'Notes', { one: 'OverviewCountOne', many: 'OverviewCountMany' }, rows.length),
        tPlural(t, 'Notes', { one: 'OverviewFolderCountOne', many: 'OverviewFolderCountMany' }, folderCount),
      ];

  const newPageOnce = async () => {
    if (creating) return;
    setCreating(true);
    try {
      await newPage();
    } finally {
      setCreating(false);
    }
  };

  // A failed write is already reported by the app's mutation handler.
  const newFolder = () =>
    createFolder.mutate(
      { name: nt('NewFolder'), parentId: null },
      { onSuccess: () => toast.success(nt('OverviewFolderCreated')) },
    );

  if (notesQuery.isError) {
    return (
      <div className="flex h-full items-center justify-center">
        <EmptyState
          icon="common/triangle-alert"
          title={nt('ListErrorTitle')}
          description={nt('ListErrorDescription')}
          action={
            <Button size='sm' variant='outline' onClick={() => void notesQuery.refetch()}>
              {nt('Retry')}
            </Button>
          }
        />
      </div>
    );
  }

  const loading = notesQuery.isPending;
  const empty = !loading && rows.length === 0;
  const noMatch = !loading && rows.length > 0 && shown.length === 0;

  return (
    <div ref={scrollRef} className="h-full min-h-0 overflow-y-auto">
      <ModuleHomePage>
        <ModuleHomeHeader
          title={nt('Title')}
          menuLabel={nt('MoreActions')}
          menuItems={[
            { id: 'new-folder', label: nt('NewFolder'), icon: 'common/folder', onSelect: newFolder },
            { id: 'import', label: t('Sidebar', 'Import'), icon: 'download', opensDialog: true, onSelect: () => openImport('notes') },
          ]}
          menuFooter={totals}
          primary={{ label: t('Sidebar', 'NewPage'), disabled: creating, onSelect: () => void newPageOnce() }}
        />

        {!loading && recents.length > 0 ? <OverviewRecent rows={recents} now={now} /> : null}

        {empty ? null : (
          <ModuleHomeSection>
            <ModuleHomeToolbar
              label={nt('OverviewTable')}
              search={{ value: search, onChange: setSearch, placeholder: nt('OverviewSearch') }}
              sort={{
                label: nt('OverviewSortFormat', { 0: nt(SORT_KEYS[sort]) }),
                options: OVERVIEW_SORTS.map((mode) => ({ id: mode, icon: SORT_ICONS[mode], label: nt(SORT_KEYS[mode]) })),
                value: sort,
                onChange: setSort,
              }}
            />
            {loading ? <SkeletonRows label={nt('OverviewLoading')} /> : null}
            {!loading && shown.length > 0 ? <OverviewTable rows={shown} now={now} scrollRef={scrollRef} /> : null}
          </ModuleHomeSection>
        )}

        {empty ? (
          <EmptyState
            className="mt-12"
            icon="common/file-text"
            title={nt('ListEmptyTitle')}
            description={nt('ListEmptyDescription')}
            action={
              <Button size='sm' disabled={creating} onClick={() => void newPageOnce()}>
                {t('Sidebar', 'NewPage')}
              </Button>
            }
          />
        ) : null}

        {noMatch ? (
          <EmptyState
            className="mt-12"
            icon="common/search"
            title={nt('OverviewNoMatchTitle')}
            description={nt('OverviewNoMatchDescription')}
          />
        ) : null}
      </ModuleHomePage>
    </div>
  );
}

function SkeletonRows({ label }: { label: string }) {
  return (
    <div
      role='status'
      aria-label={label}
      className="overflow-hidden rounded-xl bg-canvas shadow-[0_0_0_1px_var(--line-soft)]"
    >
      {Array.from({ length: SKELETON_ROWS }, (_, index) => (
        <div key={index} className="flex h-[38px] items-center gap-3 border-t border-line px-3 first:border-t-0">
          <span className="size-4 animate-pulse rounded bg-frame" />
          <span className="h-3 animate-pulse rounded bg-frame" style={{ width: `${30 + ((index * 17) % 35)}%` }} />
        </div>
      ))}
    </div>
  );
}
