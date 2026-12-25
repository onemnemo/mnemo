/** View tabs. Clicking the open tab or right clicking any tab opens its menu. Drag to reorder. */

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu"
import { useOpenAfterMenu } from "@/components/ui/menu-focus"
import { tabClass, useTabWheel } from "@/components/ui/tab-list"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { rovingIndex } from "@/lib/roving"

import { reorderTarget, slotLeft } from "./column-edits"
import { capture, DRAG_THRESHOLD, useEscapeWatch } from "./escape-watch"
import { MenuTextField } from "./MenuTextField"
import { autoScrollDelta } from "./row-drag"
import type { TabActions } from "./use-tab-actions"

export interface ViewTab {
  readonly id: string
  /** Can be empty. */
  readonly name: string
  /** The name, or the layout name if the name is empty. */
  readonly label: string
  readonly icon?: IconName
}

/** Must match the gap class on the tab list. */
const GAP = 2
/** Dragging this close to an end of the list scrolls it. */
const EDGE = 28

interface Press {
  readonly id: string
  readonly from: number
  readonly startX: number
  readonly startScroll: number
  readonly widths: readonly number[]
  readonly wasOpen: boolean
  x: number
  moved: boolean
  target: number
  frame: number
}

interface Drag {
  readonly id: string
  readonly dx: number
  readonly left: number
}

const idsOf = (views: readonly ViewTab[]) => views.map((view) => view.id).join("\n")

export function ViewTabs({
  views: stored,
  value,
  onChange,
  label,
  panelId,
  actions,
  onSettings,
  onDelete,
}: {
  views: readonly ViewTab[]
  value: string
  onChange: (viewId: string) => void
  label: string
  panelId: string
  actions: TabActions
  /** Switches to the view and opens its settings. */
  onSettings: (viewId: string) => void
  /** Shows a confirm dialog and then deletes. */
  onDelete: (viewId: string) => void
}) {
  const t = useT()
  const list = useRef<HTMLDivElement>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  // Keeps the new order until the host saves it so the tab does not jump back.
  const [dropped, setDropped] = useState<{ from: string; ids: readonly string[] } | null>(null)
  const press = useRef<Press | null>(null)
  const dragged = useRef(false)
  const escape = useEscapeWatch()
  const chosen = useRef<() => void>(() => undefined)
  const afterMenu = useOpenAfterMenu(() => chosen.current())
  useTabWheel(list)

  const storedIds = idsOf(stored)
  // Cleared here. Otherwise undoing the move would show the dropped order again.
  if (dropped && dropped.from !== storedIds) setDropped(null)
  const views =
    dropped && dropped.from === storedIds
      ? dropped.ids.flatMap((id) => stored.find((view) => view.id === id) ?? [])
      : stored

  useLayoutEffect(() => {
    const el = list.current
    const tab = el?.querySelector<HTMLElement>("[aria-selected='true']")
    if (!el || !tab) return
    if (tab.offsetLeft < el.scrollLeft) el.scrollLeft = tab.offsetLeft
    else if (tab.offsetLeft + tab.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = tab.offsetLeft + tab.offsetWidth - el.clientWidth
  }, [value, views.length])

  useEffect(
    () => () => {
      if (press.current) cancelAnimationFrame(press.current.frame)
    },
    [],
  )

  const move = (viewId: string, target: number) => {
    const others = views.filter((view) => view.id !== viewId)
    const after = target === 0 ? null : others[target - 1].id
    const ids = others.map((view) => view.id)
    ids.splice(target, 0, viewId)
    setDropped({ from: storedIds, ids })
    void actions.move(viewId, after).then((ok) => {
      if (!ok) setDropped(null)
    })
  }

  const end = () => {
    if (press.current) cancelAnimationFrame(press.current.frame)
    press.current = null
    escape.stop()
    setDrag(null)
  }

  // Cancel a drag if the views change. Its tab widths were measured at the start.
  const endRef = useRef(end)
  endRef.current = end
  useEffect(() => {
    if (press.current) endRef.current()
  }, [storedIds])

  const follow = () => {
    const current = press.current
    const el = list.current
    if (!current?.moved || !el) return
    const box = el.getBoundingClientRect()
    const left = current.widths.slice(0, current.from).reduce((sum, width) => sum + width, 0)
    const total = current.widths.reduce((sum, width) => sum + width, 0)
    const dx = current.x - current.startX + el.scrollLeft - current.startScroll
    current.target = reorderTarget(current.widths, current.from, current.x - box.left + el.scrollLeft, 0)
    setDrag({
      id: current.id,
      // Without this limit the list keeps getting wider and scrolls forever.
      dx: Math.min(Math.max(dx, -left), total - left - current.widths[current.from]),
      left: slotLeft(current.widths, current.from, current.target),
    })
  }

  const scrollAtEdge = () => {
    const current = press.current
    const el = list.current
    if (!current?.moved || !el) return
    const box = el.getBoundingClientRect()
    const before = el.scrollLeft
    el.scrollLeft += autoScrollDelta(current.x, box.left, box.right, EDGE, 8)
    if (el.scrollLeft !== before) follow()
    current.frame = requestAnimationFrame(scrollAtEdge)
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, index: number) => {
    // Setting defaultPrevented stops the menu from opening on pointerdown. preventDefault would also keep focus
    // where it is. Text typed there would then not be saved.
    event.defaultPrevented = true
    dragged.current = false
    press.current = null
    // On touch, dragging scrolls the list. The menu has move actions instead.
    if (event.button !== 0 || event.ctrlKey || event.pointerType === "touch") return
    capture(event.currentTarget, event.pointerId)
    const tabs = [...(list.current?.querySelectorAll<HTMLElement>("[role='tab']") ?? [])]
    press.current = {
      id: views[index].id,
      from: index,
      startX: event.clientX,
      startScroll: list.current?.scrollLeft ?? 0,
      widths: tabs.map((tab) => tab.offsetWidth + GAP),
      wasOpen: openId === views[index].id,
      x: event.clientX,
      moved: false,
      target: index,
      frame: 0,
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = press.current
    if (!current || (event.buttons & 1) === 0) return
    current.x = event.clientX
    if (!current.moved) {
      if (views.length < 2 || Math.abs(current.x - current.startX) < DRAG_THRESHOLD) return
      current.moved = true
      dragged.current = true
      setOpenId(null)
      escape.watch(end)
      current.frame = requestAnimationFrame(scrollAtEdge)
    }
    follow()
  }

  const onPointerUp = () => {
    const current = press.current
    if (current?.moved && current.target !== current.from) move(current.id, current.target)
    if (current?.moved) end()
  }

  const onClick = (id: string) => {
    const wasOpen = press.current?.wasOpen ?? openId === id
    press.current = null
    if (dragged.current) {
      dragged.current = false
      return
    }
    if (id !== value) onChange(id)
    else if (!wasOpen) setOpenId(id)
  }

  const later = (run: () => void) => {
    chosen.current = run
    afterMenu.choose()
  }

  return (
    <div className="relative h-9 min-w-0 shrink">
      <div ref={list} role="tablist" aria-label={label} className="relative flex h-full items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {views.map((view, index) => {
          const on = view.id === value
          const open = openId === view.id
          return (
            <Menu key={view.id} open={open} onOpenChange={(next) => setOpenId(next ? view.id : null)}>
              <MenuTrigger asChild>
                <button
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-controls={panelId}
                  tabIndex={on ? 0 : -1}
                  style={drag?.id === view.id ? { transform: `translateX(${String(drag.dx)}px)` } : undefined}
                  onPointerDown={(event) => onPointerDown(event, index)}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  onPointerCancel={end}
                  onClick={() => onClick(view.id)}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    setOpenId(view.id)
                  }}
                  onKeyDown={(event) => {
                    if (!on && (event.key === "Enter" || event.key === " ")) {
                      event.preventDefault()
                      onChange(view.id)
                      return
                    }
                    // ArrowDown on the open tab is for its menu.
                    if (on && event.key === "ArrowDown") return
                    const at = rovingIndex(event.key, index, views.length)
                    if (at === null) return
                    event.preventDefault()
                    list.current?.querySelectorAll<HTMLElement>("[role='tab']")[at]?.focus()
                  }}
                  className={tabClass(on, "pill", cn("group/tab", drag?.id === view.id && "z-10 opacity-80"))}
                >
                  {/* The icon of the open tab turns into a chevron on hover or focus to show it has a menu. */}
                  {view.icon ? (
                    <AppIcon
                      name={view.icon}
                      size={14}
                      className={on ? "group-hover/tab:hidden group-focus-visible/tab:hidden group-data-[state=open]/tab:hidden [@media(hover:none)]:hidden" : undefined}
                    />
                  ) : null}
                  {on ? (
                    <AppIcon
                      name="common/chevron-down"
                      size={14}
                      className={view.icon ? "hidden group-hover/tab:block group-focus-visible/tab:block group-data-[state=open]/tab:block [@media(hover:none)]:block" : undefined}
                    />
                  ) : null}
                  <span className="max-w-[200px] truncate">{view.label}</span>
                </button>
              </MenuTrigger>
              <MenuContent className="w-[220px]" opensDialog={afterMenu.opensDialog}>
                <MenuTextField
                  initial={view.name}
                  label={t("NotesEditor", "DatabaseViewName")}
                  placeholder={view.label}
                  onCommit={(name) => actions.rename(view.id, name)}
                  onEnter={() => setOpenId(null)}
                />
                <MenuItem icon="settings-2" onSelect={() => later(() => onSettings(view.id))}>
                  {t("NotesEditor", "DatabaseViewSettings")}
                </MenuItem>
                <MenuItem
                  icon="copy"
                  onSelect={() =>
                    void actions.duplicate(view.id).then((copy) => {
                      if (copy !== null) onChange(copy)
                    })
                  }
                >
                  {t("NotesEditor", "DatabaseDuplicateView")}
                </MenuItem>
                {views.length > 1 ? (
                  <>
                    <MenuItem icon="arrow-left" disabled={index === 0} onSelect={() => move(view.id, index - 1)}>
                      {t("NotesEditor", "DatabaseViewMoveLeft")}
                    </MenuItem>
                    <MenuItem icon="arrow-right" disabled={index === views.length - 1} onSelect={() => move(view.id, index + 1)}>
                      {t("NotesEditor", "DatabaseViewMoveRight")}
                    </MenuItem>
                  </>
                ) : null}
                <MenuSeparator />
                <MenuItem icon="trash-2" danger disabled={views.length < 2} onSelect={() => later(() => onDelete(view.id))}>
                  {t("NotesEditor", "DatabaseDeleteView")}
                </MenuItem>
              </MenuContent>
            </Menu>
          )
        })}
        {drag ? <div aria-hidden style={{ left: drag.left }} className="pointer-events-none absolute inset-y-1 z-20 w-0.5 bg-accent" /> : null}
      </div>
    </div>
  )
}
