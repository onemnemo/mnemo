import { RouteLink } from '@/app/RouteLink';
import { useAssetObjectUrl } from '@/api/asset-blob';
import { ModuleHomeSection } from '@/components/module-home/ModuleHomeSection';
import { MODULE_HOME_SECTION_LABEL } from '@/components/module-home/ModuleHomeToolbar';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';
import { useI18nStore } from '@/i18n/store';
import { useT } from '@/i18n/useT';
import { NoteMenuItems } from '@/library/NoteMenuItems';
import { NoteMark } from '@/library/tree/NoteMark';
import { formatSmart } from '@/lib/relative-date';

import { coverCss } from '../workspace/covers';
import { customCoverRequestPath } from '../workspace/cover-upload';
import type { OverviewRow } from './overview-model';
import { peekOnAlt } from './peek-on-alt';

/** The newest few pages, wherever they are filed. */
export function OverviewRecent({ rows, now }: { rows: readonly OverviewRow[]; now: number }) {
  const t = useT();

  return (
    <ModuleHomeSection aria-label={t('Notes', 'OverviewJumpBackIn')}>
      <h2 className={MODULE_HOME_SECTION_LABEL}>
        {t('Notes', 'OverviewJumpBackIn')}
      </h2>
      <div className="grid grid-cols-3 gap-3">
        {rows.map((row) => (
          <RecentTile key={row.id} row={row} now={now} />
        ))}
      </div>
    </ModuleHomeSection>
  );
}

function RecentTile({ row, now }: { row: OverviewRow; now: number }) {
  const t = useT();
  const language = useI18nStore((state) => state.language);
  const when = formatSmart(row.modifiedAt, now, t, language);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <RouteLink
          to={`#/notes/${row.id}`}
          onClick={peekOnAlt(row.id)}
          className="flex items-center gap-3 rounded-xl bg-canvas p-2.5 shadow-[0_0_0_1px_var(--line-soft)] transition-shadow hover:shadow-[0_0_0_1px_var(--line),0_2px_8px_-4px_oklch(0_0_0/0.12)]"
        >
          <Thumbnail row={row} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-ink">{row.title}</span>
            <span className="mt-0.5 block truncate text-[11.5px] text-ink-3">{when}</span>
          </span>
        </RouteLink>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <NoteMenuItems id={row.id} title={row.title} favourite={row.favourite} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The page's cover when it has one, with the icon it is known by over it. */
function Thumbnail({ row }: { row: OverviewRow }) {
  const url = useAssetObjectUrl(customCoverRequestPath(row.cover));
  const css = coverCss(row.cover);

  return (
    <span
      aria-hidden
      className="relative grid h-[54px] w-[72px] shrink-0 place-items-center overflow-hidden rounded-lg bg-canvas-sunken"
      style={css ? { background: css } : undefined}
    >
      {url ? <img src={url} alt="" draggable={false} className="absolute inset-0 size-full object-cover" /> : null}
      <span className="relative scale-125">
        <NoteMark icon={row.icon} />
      </span>
    </span>
  );
}
