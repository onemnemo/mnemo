import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';

import { RouteLink } from '@/app/RouteLink';
import { AppIcon } from '@/components/icon/AppIcon';
import type { IconName } from '@/components/icon/icon-registry';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu';
import { useI18nStore } from '@/i18n/store';
import { useT } from '@/i18n/useT';
import { NoteMenuItems } from '@/library/NoteMenuItems';
import { NoteMark } from '@/library/tree/NoteMark';
import { useRowWindow } from '@/library/tree/useRowWindow';
import { formatSmart } from '@/lib/relative-date';

import { hueOfTag, useTagColours, type TagColours } from '../tags/tag-colours';
import type { OverviewRow } from './overview-model';
import { peekOnAlt } from './peek-on-alt';

/** A 37px row and the 1px rule above it. */
export const OVERVIEW_ROW_STRIDE = 38;

const MAX_TAGS = 2;
const COLUMNS = 'minmax(0,1fr) 160px 200px 160px';

const HEADERS: readonly { key: string; icon: IconName }[] = [
  { key: 'OverviewColName', icon: 'common/file-text' },
  { key: 'OverviewColFolder', icon: 'common/folder' },
  { key: 'OverviewColTags', icon: 'tag' },
  { key: 'OverviewColEdited', icon: 'clock' },
];

/** Every page as a row. Only the rows near the viewport are drawn, plus the one holding focus. */
export function OverviewTable({
  rows,
  now,
  scrollRef,
}: {
  rows: readonly OverviewRow[];
  now: number;
  scrollRef: RefObject<HTMLElement | null>;
}) {
  const t = useT();
  const listRef = useRef<HTMLDivElement>(null);
  const colours = useTagColours();
  const { start, end, scrollToIndex } = useRowWindow({
    count: rows.length,
    scrollRef,
    listRef,
    stride: OVERVIEW_ROW_STRIDE,
  });
  // The row that takes Tab, and the row holding focus now, which stays drawn when it scrolls out of the window.
  const [tab, setTab] = useState(0);
  const [held, setHeld] = useState<number | null>(null);
  const pending = useRef<number | null>(null);

  const tabIndex = Math.min(tab, Math.max(0, rows.length - 1));
  const pinned = held !== null && held < rows.length && (held < start || held >= end) ? held : null;
  const gap = (key: string, rowsHigh: number) => <div key={key} aria-hidden style={{ height: rowsHigh * OVERVIEW_ROW_STRIDE }} />;
  const row = (index: number) => (
    <PageRow key={rows[index].id} row={rows[index]} index={index} tab={index === tabIndex} now={now} colours={colours} />
  );
  // One keyed list, so the row holding focus is the same element whether it is drawn in the window or pinned beside it.
  const children = [];
  if (pinned !== null && pinned < start) children.push(gap('top', pinned), row(pinned), gap('gap', start - pinned - 1));
  else children.push(gap('top', start));
  for (let i = start; i < end; i += 1) children.push(row(i));
  if (pinned !== null && pinned >= end) children.push(gap('gap', pinned - end), row(pinned), gap('bottom', rows.length - pinned - 1));
  else children.push(gap('bottom', rows.length - end));

  useLayoutEffect(() => {
    const index = pending.current;
    if (index === null) return;
    const link = listRef.current?.querySelector<HTMLElement>(`[data-row-index="${index}"] [data-row-link]`);
    if (!link) return;
    pending.current = null;
    link.focus();
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (!target.hasAttribute('data-row-link') || event.altKey || event.ctrlKey || event.metaKey) return;
    const at = Number(target.closest<HTMLElement>('[data-row-index]')?.dataset.rowIndex);
    const last = rows.length - 1;
    const next =
      event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? last : null;
    if (next === null) return;
    event.preventDefault();
    const clamped = Math.max(0, Math.min(last, next));
    pending.current = clamped;
    setTab(clamped);
    setHeld(clamped);
    scrollToIndex(clamped);
  };

  return (
    <div
      role="grid"
      aria-label={t('Notes', 'OverviewTable')}
      aria-rowcount={rows.length + 1}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        const index = event.target.closest<HTMLElement>('[data-row-index]')?.dataset.rowIndex;
        if (index === undefined) return;
        setHeld(Number(index));
        setTab(Number(index));
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHeld(null);
      }}
      className="overflow-hidden rounded-xl bg-canvas shadow-[0_0_0_1px_var(--line-soft)]"
    >
      <div role="row" className="grid h-9 items-center text-[12.5px] text-ink-3" style={{ gridTemplateColumns: COLUMNS }}>
        {HEADERS.map((header) => (
          <span key={header.key} role="columnheader" className="flex min-w-0 items-center gap-1.5 px-3">
            <AppIcon name={header.icon} size={14} />
            <span className="truncate">{t('Notes', header.key)}</span>
          </span>
        ))}
      </div>
      <div ref={listRef}>{children}</div>
    </div>
  );
}

function PageRow({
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
            <NoteMark icon={row.icon} />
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
              <TagPill key={tag} tag={tag} colours={colours} />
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

function TagPill({ tag, colours }: { tag: string; colours: TagColours }) {
  return (
    <span
      className="inline-flex min-w-0 max-w-[96px] shrink items-center rounded-full bg-[oklch(0.62_0.14_var(--tag-hue)/0.16)] px-2 py-0.5 text-[12px] font-medium text-[oklch(0.78_0.12_var(--tag-hue))] [[data-theme=light]_&]:text-[oklch(0.42_0.13_var(--tag-hue))]"
      style={{ '--tag-hue': hueOfTag(tag, colours) } as CSSProperties}
    >
      <span className="truncate">{tag}</span>
    </span>
  );
}
