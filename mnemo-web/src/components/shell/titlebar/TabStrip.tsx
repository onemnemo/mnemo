import { useEffect, useRef } from 'react';

import { DropdownMenu } from 'radix-ui';

import { survivingNeighbour, tabsToClose, type TabCloseScope } from '@/app/tabs/model';
import { AppIcon } from '@/components/icon/AppIcon';
import { Menu, MenuContent, MenuTrigger } from '@/components/ui/menu';
import { itemClass } from '@/components/ui/menu-styles';
import { useT } from '@/i18n/useT';
import { isMac } from '@/keybinds/chord';
import { usePointerDrag } from '@/lib/dnd/usePointerDrag';
import { useMeasuredWidth } from '@/lib/useMeasuredWidth';
import { cn } from '@/lib/utils';

import { TabContextMenu } from './TabContextMenu';
import { useTabWarm } from './useTabWarm';
import { tabMenuItems } from './tab-menu-items';

export interface StripTab {
  /** The tab's key. */
  readonly id: string;
  readonly title: string;
  /** The glyph drawn when the page has no emoji of its own. */
  readonly icon: string;
  readonly emoji: string | null;
  /** Titles of the notes above this one, topmost first. Empty for a top level note. */
  readonly parents?: readonly string[];
  /** Set when the tab shows a note, which is what a side peek can open. */
  readonly peekNoteId?: string;
  /** Set when the tab shows Home, which a lone tab cannot close. */
  readonly home?: boolean;
}

/** The glyph a tab leads with, shared by the strip and the menu. */
function TabGlyph({ tab }: { tab: StripTab }) {
  return tab.emoji ? (
    <span aria-hidden className="w-[15px] shrink-0 text-center text-[13px] leading-none">{tab.emoji}</span>
  ) : (
    <AppIcon name={tab.icon} size={15} className="shrink-0 text-ink-3" />
  );
}

/** Titles shared by more than one open tab. Only those rows show their parent. */
function ambiguousTitles(tabs: readonly StripTab[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const tab of tabs) {
    if (seen.has(tab.title)) twice.add(tab.title);
    seen.add(tab.title);
  }
  return twice;
}

/** A tab being dragged, by identity rather than index, so a refetch cannot stale it. */
interface TabHandle {
  readonly id: string;
}

/** Where a drop would land: the slot index, and where to paint the insertion line. */
interface TabTarget {
  readonly index: number;
  readonly x: number;
}

const TAB_MIN = 120;
const PLUS_W = 28;
const OVERFLOW_W = 48;

/** How many tabs fit in the strip's content width, with room for the overflow button when some do not. */
function visibleCount(total: number, width: number): number {
  if (width <= 0) return total;
  const room = width - PLUS_W;
  if (total * TAB_MIN <= room) return total;
  return Math.max(1, Math.floor((room - OVERFLOW_W) / TAB_MIN));
}

/** The tabs that stay in the strip, the active one in the last slot when it came from the overflow. */
function visibleTabs(tabs: readonly StripTab[], count: number, activeId?: string): readonly StripTab[] {
  if (count >= tabs.length) return tabs;
  const head = tabs.slice(0, count);
  const active = tabs.find((tab) => tab.id === activeId);
  if (!active || head.includes(active)) return head;
  return [...head.slice(0, count - 1), active];
}

/** The tabs in the title bar: 190px each, shrinking to 120px, then the rest wait in an overflow menu. */
export function TabStrip({
  tabs,
  activeId,
  onSelect,
  onClose,
  onCloseScope,
  onReorder,
  onAdd,
  addHint,
  onOpenInPeek,
  onWarm,
}: {
  tabs: readonly StripTab[];
  activeId?: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onCloseScope: (id: string, scope: TabCloseScope) => void;
  onReorder: (id: string, toIndex: number) => void;
  onAdd: () => void;
  /** The new tab button's tooltip, usually its label and shortcut. */
  addHint?: string;
  /** Offered only where a side panel exists to show a note in. */
  onOpenInPeek?: (noteId: string) => void;
  /** Called for an inactive tab the pointer has rested on or the keyboard has reached. */
  onWarm?: (id: string) => void;
}) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const tt = (key: string) => t('Topbar', key);
  const barRef = useRef<HTMLDivElement | null>(null);
  const ids = tabs.map((tab) => tab.id);
  const canClose = tabs.length > 1 || tabs[0]?.home !== true;
  const { ref: measureStrip, width: stripWidth } = useMeasuredWidth<HTMLDivElement>();
  const shown = visibleTabs(tabs, visibleCount(tabs.length, stripWidth), activeId);
  const hidden = tabs.filter((tab) => !shown.includes(tab));
  const ambiguous = ambiguousTitles(hidden);
  const overflowRef = useRef<HTMLButtonElement | null>(null);
  const focusedTab = useRef<string | null>(null);
  const warm = useTabWarm(onWarm);
  const shownKey = shown.map((tab) => tab.id).join('|');

  const tabElement = (id: string | undefined) =>
    [...(barRef.current?.querySelectorAll<HTMLElement>('[data-tab-id]') ?? [])].find((el) => el.dataset.tabId === id);

  /** The tab to focus once a close has rendered, as the menu's own return target may be gone. */
  const focusAfterClose = useRef<string | null>(null);

  useEffect(() => {
    const id = focusAfterClose.current;
    if (id === null) return;
    focusAfterClose.current = null;
    tabElement(id)?.focus();
  }, [tabs]);

  // A focused tab that left the strip hands focus to the active tab, or the overflow button.
  useEffect(() => {
    const id = focusedTab.current;
    if (id === null || shownKey.split('|').includes(id)) return;
    focusedTab.current = null;
    (tabElement(activeId) ?? overflowRef.current)?.focus();
  }, [shownKey, activeId]);

  /** A scope closes a whole range of tabs at once; `null` closes just this one. */
  function closeVerb(id: string, scope: TabCloseScope | null): () => void {
    return () => {
      const closing = scope === null ? [id] : tabsToClose(ids, id, scope);
      focusAfterClose.current = closing.includes(id) ? survivingNeighbour(shown.map((tab) => tab.id), closing, id) : id;
      if (scope === null) onClose(id);
      else onCloseScope(id, scope);
    };
  }

  const drag = usePointerDrag<TabHandle, TabTarget, { id: string; index: number; settle?: { id: string; index: number } }>({
    getKey: (handle) => handle.id,
    resolve: (pointer) => {
      const bar = barRef.current;
      if (!bar) return null;
      const rects = [...bar.querySelectorAll('[data-tab-id]')].map((el) => el.getBoundingClientRect());
      if (rects.length === 0) return null;
      const barLeft = bar.getBoundingClientRect().left;
      const index = rects.findIndex((rect) => pointer.x < rect.left + rect.width / 2);
      const slot = index === -1 ? rects.length : index;
      const edge = slot === rects.length ? rects[rects.length - 1].right : rects[slot].left;
      return { index: slot, x: edge - barLeft };
    },
    plan: (handle, target) => {
      const count = shown.length;
      const last = shown[count - 1];
      // A swapped-in active tab is made real first, so the drop lands among tabs that stay visible.
      const swapped = count < tabs.length && tabs.indexOf(last) >= count;
      const order = swapped ? [...tabs.filter((tab) => tab !== last).slice(0, count - 1), last] : tabs;
      const from = order.findIndex((tab) => tab.id === handle.id);
      if (from === -1) return null;
      const slot = Math.min(target.index, count);
      // A drop either side of the tab's own slot is where it already is.
      if (slot === from || slot === from + 1) return null;
      return {
        id: handle.id,
        index: slot > from ? slot - 1 : slot,
        settle: swapped ? { id: last.id, index: count - 1 } : undefined,
      };
    },
    onDrop: (plan) => {
      if (plan.settle) onReorder(plan.settle.id, plan.settle.index);
      onReorder(plan.id, plan.index);
    },
    sameTarget: (a, b) => a?.index === b?.index,
    // The close button owns its own press; dragging from it would be a misfire.
    ignorePressWithin: 'button',
  });

  /** Roving focus: the arrows move across the visible tabs and switch to the one they land on. */
  function handleTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>, index: number): void {
    if (shown.length === 0) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(shown[index].id);
      return;
    }
    // The key labelled delete on a Mac sends Backspace.
    if (event.key === 'Delete' || (isMac && event.key === 'Backspace')) {
      if (!canClose) return;
      event.preventDefault();
      closeVerb(shown[index].id, null)();
      return;
    }
    let nextIndex: number;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % shown.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + shown.length) % shown.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = shown.length - 1;
    else return;

    event.preventDefault();
    const next = shown[nextIndex];
    onSelect(next.id);
    tabElement(next.id)?.focus();
  }

  return (
    <div ref={measureStrip} className="ml-1.5 flex h-[34px] min-w-0 flex-1 items-end self-end pr-6">
      <div
        ref={barRef}
        role="tablist"
        aria-label={tt('TabsLabel')}
        className="relative flex h-[34px] min-w-0 items-end"
      >
        {drag.target ? (
          <span
            aria-hidden
            className="pointer-events-none absolute top-1 z-10 h-[26px] w-0.5 rounded-full bg-[var(--accent)]"
            style={{ left: drag.target.x }}
          />
        ) : null}

        {shown.map((tab) => {
          const index = tabs.indexOf(tab);
          const active = tab.id === activeId;
          const entries = tabMenuItems({
            index,
            count: tabs.length,
            canClose,
            t,
            on: {
              close: closeVerb(tab.id, null),
              closeOthers: closeVerb(tab.id, 'others'),
              closeLeft: closeVerb(tab.id, 'left'),
              closeRight: closeVerb(tab.id, 'right'),
              openInPeek: onOpenInPeek && tab.peekNoteId ? () => onOpenInPeek(tab.peekNoteId as string) : undefined,
            },
          });
          return (
            <TabContextMenu key={tab.id} entries={entries}>
              <div
                data-tab-id={tab.id}
                role="tab"
                aria-selected={active}
                aria-posinset={index + 1}
                aria-setsize={tabs.length}
                aria-keyshortcuts={canClose ? (isMac ? 'Delete Backspace Meta+W' : 'Delete Control+W') : undefined}
                tabIndex={active ? 0 : -1}
                onFocus={() => {
                  focusedTab.current = tab.id;
                  if (!active) warm.rest(tab.id);
                }}
                onPointerEnter={() => {
                  if (!active) warm.rest(tab.id);
                }}
                onPointerLeave={warm.cancel}
                onBlur={(event) => {
                  warm.cancel();
                  if (event.currentTarget.isConnected) focusedTab.current = null;
                }}
                onPointerDown={(event) => {
                  // Middle click closes, and preventDefault stops the platform scroll widget.
                  if (event.button === 1) {
                    event.preventDefault();
                    if (canClose) closeVerb(tab.id, null)();
                    return;
                  }
                  drag.press(event, { id: tab.id });
                }}
                onClick={() => !drag.suppressClick(tab.id) && onSelect(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, shown.indexOf(tab))}
                title={tab.parents?.length ? [...tab.parents, tab.title].join(' / ') : undefined}
                style={{ opacity: drag.sourceKey === tab.id ? 0.35 : undefined }}
                className={cn(
                  'no-drag group/tab relative flex h-[34px] w-[190px] min-w-[120px] flex-[0_1_auto] cursor-pointer items-center gap-2 rounded-t-lg pl-3 pr-1.5 text-[13px] font-medium outline-none transition-colors',
                  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
                  active ? 'bg-canvas text-ink' : 'text-ink-2 hover:bg-frame-hover focus-visible:bg-frame-hover',
                )}
              >
                <TabGlyph tab={tab} />
                <span className="min-w-0 flex-1 truncate">{tab.title}</span>
                {/* The active tab keeps its button in the row. The others lay it over the title's end. */}
                {canClose ? (
                <span
                  className={cn(
                    active
                      ? 'flex shrink-0'
                      : 'pointer-events-none absolute inset-y-0 right-0 flex items-center rounded-tr-lg bg-gradient-to-l from-frame-hover from-60% to-transparent pl-6 pr-1.5 opacity-0 transition-opacity group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 group-focus-visible/tab:pointer-events-auto group-focus-visible/tab:opacity-100',
                  )}
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={nt('CloseTabFormat', { 0: tab.title })}
                    onClick={(event) => {
                      event.stopPropagation();
                      onClose(tab.id);
                    }}
                    className="grid size-[22px] shrink-0 place-items-center rounded-md text-ink-3 hover:bg-frame-active hover:text-ink"
                  >
                    <AppIcon name="x" size={13} />
                  </button>
                </span>
                ) : null}
              </div>
            </TabContextMenu>
          );
        })}
      </div>
      {hidden.length > 0 ? (
        <Menu>
          <MenuTrigger asChild>
            <button
              type="button"
              ref={overflowRef}
              aria-label={nt('MoreTabsFormat', { 0: hidden.length })}
              title={nt('MoreTabsFormat', { 0: hidden.length })}
              className="mb-[5px] flex h-5 shrink-0 items-center gap-0.5 rounded-md px-1 text-[12px] font-medium text-ink-3 outline-none transition-colors hover:bg-frame-hover hover:text-ink focus-visible:bg-frame-hover"
            >
              <AppIcon name="chevron-down" size={13} />
              <span>{`+${hidden.length}`}</span>
            </button>
          </MenuTrigger>
          <MenuContent
            align="end"
            className="max-h-[var(--radix-dropdown-menu-content-available-height)] max-w-[320px] overflow-y-auto"
          >
            {hidden.map((tab) => {
              const parent = ambiguous.has(tab.title) ? tab.parents?.[tab.parents.length - 1] : undefined;
              return (
                <DropdownMenu.Item
                  key={tab.id}
                  onSelect={() => onSelect(tab.id)}
                  className={cn(itemClass(), 'gap-2')}
                >
                  <TabGlyph tab={tab} />
                  <span className="min-w-0 flex-1 truncate">
                    {tab.title}
                    {parent !== undefined ? <span className="ml-1.5 font-normal text-ink-3">{parent}</span> : null}
                  </span>
                </DropdownMenu.Item>
              );
            })}
          </MenuContent>
        </Menu>
      ) : null}
      <button
        type="button"
        aria-label={tt('NewTab')}
        title={addHint ?? tt('NewTab')}
        onClick={onAdd}
        className="mb-[3px] grid size-7 shrink-0 place-items-center rounded-md text-ink-2 outline-none transition-colors hover:bg-frame-hover hover:text-ink focus-visible:bg-frame-hover"
      >
        <AppIcon name="plus" size={16} />
      </button>
    </div>
  );
}
