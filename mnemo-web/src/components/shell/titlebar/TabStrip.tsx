import { useEffect, useRef } from "react"

import { DropdownMenu } from "radix-ui"

import { survivingNeighbour, tabsToClose, type TabCloseScope } from "@/app/tabs/model"
import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS_INSET } from "@/components/ui/interaction"
import { Menu, MenuContent, MenuTrigger } from "@/components/ui/menu"
import { itemClass } from "@/components/ui/menu-styles"
import { Tooltip } from "@/components/ui/tooltip"
import { useT } from "@/i18n/useT"
import { isMac } from "@/keybinds/chord"
import { usePointerDrag } from "@/lib/dnd/usePointerDrag"
import { useMeasuredWidth } from "@/lib/useMeasuredWidth"
import { cn } from "@/lib/utils"

import { TabContextMenu } from "./TabContextMenu"
import { TabGlyph } from "./TabGlyph"
import { useTabWarm } from "./useTabWarm"
import { tabMenuItems } from "./tab-menu-items"

export interface StripTab {
  readonly id: string
  readonly title: string
  readonly icon: string
  readonly emoji: string | null
  readonly parents?: readonly string[]
  readonly peekNoteId?: string
}

function ambiguousTitles(tabs: readonly StripTab[]): ReadonlySet<string> {
  const seen = new Set<string>()
  const twice = new Set<string>()
  for (const tab of tabs) {
    if (seen.has(tab.title)) twice.add(tab.title)
    seen.add(tab.title)
  }
  return twice
}

// Identity rather than index so a refetch cannot leave it stale.
interface TabHandle {
  readonly id: string
}

interface TabTarget {
  readonly index: number
  readonly x: number
}

const TAB_MIN = 120
const PLUS_W = 28
const OVERFLOW_W = 48

function visibleCount(total: number, width: number): number {
  if (width <= 0) return total
  const room = width - PLUS_W
  if (total * TAB_MIN <= room) return total
  return Math.max(1, Math.floor((room - OVERFLOW_W) / TAB_MIN))
}

function visibleTabs(tabs: readonly StripTab[], count: number, activeId?: string): readonly StripTab[] {
  if (count >= tabs.length) return tabs
  const head = tabs.slice(0, count)
  const active = tabs.find((tab) => tab.id === activeId)
  if (!active || head.includes(active)) return head
  return [...head.slice(0, count - 1), active]
}

export function TabStrip({
  tabs,
  activeId,
  canClose,
  onSelect,
  onClose,
  onCloseScope,
  onReorder,
  onAdd,
  addChord,
  onOpenInPeek,
  onWarm,
}: {
  tabs: readonly StripTab[]
  activeId?: string
  canClose: boolean
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onCloseScope: (id: string, scope: TabCloseScope) => void
  onReorder: (id: string, toIndex: number) => void
  onAdd: () => void
  addChord?: string | null
  onOpenInPeek?: (noteId: string) => void
  onWarm?: (id: string) => void
}) {
  const t = useT()
  const nt = (key: string, params?: Record<string, string | number>) => t("Notes", key, params)
  const tt = (key: string) => t("Topbar", key)
  const barRef = useRef<HTMLDivElement | null>(null)
  const ids = tabs.map((tab) => tab.id)
  const { ref: measureStrip, width: stripWidth } = useMeasuredWidth<HTMLDivElement>()
  const shown = visibleTabs(tabs, visibleCount(tabs.length, stripWidth), activeId)
  const hidden = tabs.filter((tab) => !shown.includes(tab))
  const ambiguous = ambiguousTitles(hidden)
  const overflowRef = useRef<HTMLButtonElement | null>(null)
  const focusedTab = useRef<string | null>(null)
  const warm = useTabWarm(onWarm)
  const shownKey = shown.map((tab) => tab.id).join("|")

  const tabElement = (id: string | undefined) =>
    [...(barRef.current?.querySelectorAll<HTMLElement>("[data-tab-id]") ?? [])].find((el) => el.dataset.tabId === id)

  // Focused once the close renders. The menu's own return target may be gone.
  const focusAfterClose = useRef<string | null>(null)

  useEffect(() => {
    const id = focusAfterClose.current
    if (id === null) return
    focusAfterClose.current = null
    tabElement(id)?.focus()
  }, [tabs])

  useEffect(() => {
    const id = focusedTab.current
    if (id === null || shownKey.split("|").includes(id)) return
    focusedTab.current = null
    ;(tabElement(activeId) ?? overflowRef.current)?.focus()
  }, [shownKey, activeId])

  function closeVerb(id: string, scope: TabCloseScope | null): () => void {
    return () => {
      const closing = scope === null ? [id] : tabsToClose(ids, id, scope)
      focusAfterClose.current = closing.includes(id) ? survivingNeighbour(shown.map((tab) => tab.id), closing, id) : id
      if (scope === null) onClose(id)
      else onCloseScope(id, scope)
    }
  }

  const drag = usePointerDrag<TabHandle, TabTarget, { id: string; index: number; settle?: { id: string; index: number } }>({
    getKey: (handle) => handle.id,
    resolve: (pointer) => {
      const bar = barRef.current
      if (!bar) return null
      const rects = [...bar.querySelectorAll("[data-tab-id]")].map((el) => el.getBoundingClientRect())
      if (rects.length === 0) return null
      const barLeft = bar.getBoundingClientRect().left
      const index = rects.findIndex((rect) => pointer.x < rect.left + rect.width / 2)
      const slot = index === -1 ? rects.length : index
      const edge = slot === rects.length ? rects[rects.length - 1].right : rects[slot].left
      return { index: slot, x: edge - barLeft }
    },
    plan: (handle, target) => {
      const count = shown.length
      const last = shown[count - 1]
      // A swapped-in active tab is settled first so the drop lands among visible tabs.
      const swapped = count < tabs.length && tabs.indexOf(last) >= count
      const order = swapped ? [...tabs.filter((tab) => tab !== last).slice(0, count - 1), last] : tabs
      const from = order.findIndex((tab) => tab.id === handle.id)
      if (from === -1) return null
      const slot = Math.min(target.index, count)
      if (slot === from || slot === from + 1) return null
      return {
        id: handle.id,
        index: slot > from ? slot - 1 : slot,
        settle: swapped ? { id: last.id, index: count - 1 } : undefined,
      }
    },
    onDrop: (plan) => {
      if (plan.settle) onReorder(plan.settle.id, plan.settle.index)
      onReorder(plan.id, plan.index)
    },
    sameTarget: (a, b) => a?.index === b?.index,
    // The close button owns its own press. Dragging from it would be a misfire.
    ignorePressWithin: "button",
  })

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>, index: number): void {
    if (shown.length === 0) return
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      onSelect(shown[index].id)
      return
    }
    // The Delete key on a Mac sends Backspace.
    if (event.key === "Delete" || (isMac && event.key === "Backspace")) {
      if (!canClose) return
      event.preventDefault()
      closeVerb(shown[index].id, null)()
      return
    }
    let nextIndex: number
    if (event.key === "ArrowRight") nextIndex = (index + 1) % shown.length
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + shown.length) % shown.length
    else if (event.key === "Home") nextIndex = 0
    else if (event.key === "End") nextIndex = shown.length - 1
    else return

    event.preventDefault()
    const next = shown[nextIndex]
    onSelect(next.id)
    tabElement(next.id)?.focus()
  }

  return (
    <div ref={measureStrip} className="ml-1.5 flex h-[34px] min-w-0 flex-1 items-end self-end pr-6">
      <div
        ref={barRef}
        role="tablist"
        aria-label={tt("TabsLabel")}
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
          const index = tabs.indexOf(tab)
          const active = tab.id === activeId
          const entries = tabMenuItems({
            index,
            count: tabs.length,
            canClose,
            t,
            on: {
              close: closeVerb(tab.id, null),
              closeOthers: closeVerb(tab.id, "others"),
              closeLeft: closeVerb(tab.id, "left"),
              closeRight: closeVerb(tab.id, "right"),
              openInPeek: onOpenInPeek && tab.peekNoteId ? () => onOpenInPeek(tab.peekNoteId as string) : undefined,
            },
          })
          return (
            <TabContextMenu key={tab.id} entries={entries}>
              <div
                data-tab-id={tab.id}
                role="tab"
                aria-selected={active}
                aria-posinset={index + 1}
                aria-setsize={tabs.length}
                aria-keyshortcuts={canClose ? (isMac ? "Delete Backspace Meta+W" : "Delete Control+W") : undefined}
                tabIndex={active ? 0 : -1}
                onFocus={() => {
                  focusedTab.current = tab.id
                  if (!active) warm.rest(tab.id)
                }}
                onPointerEnter={() => {
                  if (!active) warm.rest(tab.id)
                }}
                onPointerLeave={warm.cancel}
                onBlur={(event) => {
                  warm.cancel()
                  if (event.currentTarget.isConnected) focusedTab.current = null
                }}
                onPointerDown={(event) => {
                  // preventDefault stops the platform scroll widget on a middle press.
                  if (event.button === 1) {
                    event.preventDefault()
                    if (canClose) closeVerb(tab.id, null)()
                    return
                  }
                  if (!active && event.button === 0) warm.now(tab.id)
                  drag.press(event, { id: tab.id })
                }}
                onClick={() => !drag.suppressClick(tab.id) && onSelect(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, shown.indexOf(tab))}
                title={tab.parents?.length ? [...tab.parents, tab.title].join(" / ") : undefined}
                style={{ opacity: drag.sourceKey === tab.id ? 0.35 : undefined }}
                className={cn(
                  "no-drag group/tab relative flex h-[34px] w-[190px] min-w-[120px] flex-[0_1_auto] cursor-pointer items-center gap-2 rounded-t-lg pl-3 pr-[7px] text-[13px] transition-colors duration-[var(--duration-fast)]",
                  FOCUS_INSET,
                  active
                    ? "bg-canvas font-medium text-ink"
                    : "text-ink-3 hover:bg-[color-mix(in_oklab,var(--frame-hover)_65%,transparent)] hover:text-ink focus-visible:text-ink",
                )}
              >
                <TabGlyph tab={tab} className={active ? "text-ink-2" : undefined} />
                <span className="min-w-0 flex-1 overflow-hidden whitespace-nowrap [mask-image:linear-gradient(to_right,#000_calc(100%_-_10px),transparent)]">
                  {tab.title}
                </span>
                {canClose ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-label={nt("CloseTabFormat", { 0: tab.title })}
                    onClick={(event) => {
                      event.stopPropagation()
                      onClose(tab.id)
                    }}
                    className={cn(
                      "grid size-5 shrink-0 place-items-center rounded-[5px] text-ink-3 transition duration-[var(--duration-fast)] hover:bg-frame-active hover:text-ink",
                      // Without pointer events a tap on the hidden button selects the tab.
                      !active &&
                        "pointer-events-none opacity-0 group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 group-focus-visible/tab:pointer-events-auto group-focus-visible/tab:opacity-100",
                    )}
                  >
                    <AppIcon name="x" size={12} strokeWidth={2.25} />
                  </button>
                ) : null}
              </div>
            </TabContextMenu>
          )
        })}
      </div>
      {hidden.length > 0 ? (
        <Menu>
          <MenuTrigger asChild>
            <button
              type="button"
              ref={overflowRef}
              aria-label={nt("MoreTabsFormat", { 0: hidden.length })}
              title={nt("MoreTabsFormat", { 0: hidden.length })}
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
              const parent = ambiguous.has(tab.title) ? tab.parents?.[tab.parents.length - 1] : undefined
              return (
                <DropdownMenu.Item
                  key={tab.id}
                  onSelect={() => onSelect(tab.id)}
                  className={cn(itemClass(), "gap-2")}
                >
                  <TabGlyph tab={tab} />
                  <span className="min-w-0 flex-1 truncate">
                    {tab.title}
                    {parent !== undefined ? <span className="ml-1.5 font-normal text-ink-3">{parent}</span> : null}
                  </span>
                </DropdownMenu.Item>
              )
            })}
          </MenuContent>
        </Menu>
      ) : null}
      <Tooltip label={tt("NewTab")} chord={addChord}>
        <button
          type="button"
          aria-label={tt("NewTab")}
          onClick={onAdd}
          className="mb-[3px] grid size-7 shrink-0 place-items-center rounded-md text-ink-4 outline-none transition-colors duration-[var(--duration-fast)] group-hover/bar:text-ink-3 hover:bg-frame-hover hover:text-ink! focus-visible:bg-frame-hover focus-visible:text-ink!"
        >
          <AppIcon name="plus" size={16} />
        </button>
      </Tooltip>
    </div>
  )
}
