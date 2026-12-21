import { RouteLink } from '@/app/RouteLink';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';
import { TagPill } from '@/components/ui/tag-pill';
import { useI18nStore } from '@/i18n/store';
import { useT } from '@/i18n/useT';
import { NoteMenuItems } from '@/library/NoteMenuItems';
import { NoteMark } from '@/library/tree/NoteMark';
import { formatSmart } from '@/lib/relative-date';

import { hueOfTag, type TagColours } from '../tags/tag-colours';
import { COLUMNS, MAX_TAGS } from './overview-table-layout';
import type { OverviewRow } from './overview-model';
import { peekOnAlt } from './peek-on-alt';

export function PageRow({
  row,
  index,
  tab,
  now,
  colours,
}: {
  row: OverviewRow;
  index: number;
  tab: boolean;
  now: number;
  colours: TagColours;
}) {
  const t = useT();
  const language = useI18nStore((state) => state.language);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="row"
          aria-rowindex={index + 2}
          data-row-index={index}
          className="relative grid h-[38px] w-full items-center border-t border-line text-[14px] text-ink transition-colors hover:bg-frame-hover"
          style={{ gridTemplateColumns: COLUMNS }}
        >
          <span role="gridcell" className="flex min-w-0 items-center gap-2 px-3 font-medium">
            <NoteMark icon={row.icon} empty={row.isEmpty} database={row.isDatabase} />
            <RouteLink
              data-row-link
              to={`#/notes/${row.id}`}
              tabIndex={tab ? 0 : -1}
              onClick={peekOnAlt(row.id)}
              className="min-w-0 truncate outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
            >
              {row.title}
            </RouteLink>
          </span>
          <span role="gridcell" className="min-w-0 truncate px-3 text-ink-3">
            {row.folderName}
          </span>
          <span role="gridcell" className="flex min-w-0 items-center gap-1 overflow-hidden px-3">
            {row.tags.slice(0, MAX_TAGS).map((tag) => (
              <TagPill key={tag} hue={hueOfTag(tag, colours)} className="min-w-0 max-w-[96px] shrink">
                <span className="truncate">{tag}</span>
              </TagPill>
            ))}
            {row.tags.length > MAX_TAGS ? (
              <span className="shrink-0 text-[12px] text-ink-3">+{row.tags.length - MAX_TAGS}</span>
            ) : null}
          </span>
          <span role="gridcell" className="min-w-0 truncate px-3 text-ink-3">
            {formatSmart(row.modifiedAt, now, t, language)}
          </span>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <NoteMenuItems id={row.id} title={row.title} favourite={row.favourite} />
      </ContextMenuContent>
    </ContextMenu>
  );
}
