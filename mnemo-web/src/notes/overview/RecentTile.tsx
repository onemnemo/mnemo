import { RouteLink } from '@/app/RouteLink';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';
import { useI18nStore } from '@/i18n/store';
import { useT } from '@/i18n/useT';
import { NoteMenuItems } from '@/library/NoteMenuItems';
import { formatSmart } from '@/lib/relative-date';

import type { OverviewRow } from './overview-model';
import { peekOnAlt } from './peek-on-alt';
import { Thumbnail } from './Thumbnail';

export function RecentTile({ row, now }: { row: OverviewRow; now: number }) {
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
