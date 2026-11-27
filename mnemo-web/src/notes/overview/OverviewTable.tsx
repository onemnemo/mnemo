import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';

import { AppIcon } from '@/components/icon/AppIcon';
import type { IconName } from '@/components/icon/icon-registry';
import { useT } from '@/i18n/useT';
import { useRowWindow } from '@/library/tree/useRowWindow';

import { useTagColours } from '../tags/tag-colours';
import type { OverviewRow } from './overview-model';
import { COLUMNS, OVERVIEW_ROW_STRIDE } from './overview-table-layout';
import { PageRow } from './PageRow';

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
