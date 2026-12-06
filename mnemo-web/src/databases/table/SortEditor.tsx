/** The popover of the sort pill: each sort with its property and direction, reorder by drag, add and delete. */

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { Menu, MenuCheckItem, MenuContent, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { specOf } from "../model/registry"
import type { DatabaseSchema, ViewSort } from "../model/schema"
import { moveId, propertyLabel } from "./column-edits"
import { afterIdFor, pickableProperties, sortDropIndex, usablePropertyOf } from "./filter-model"
import { PropertyMenu } from "./PropertyMenu"
import type { ViewActions } from "./use-view-actions"

interface Drag {
  readonly id: string
  readonly target: number
}

function capture(element: HTMLElement, pointerId: number) {
  try {
    element.setPointerCapture(pointerId)
  } catch {
    // Not supported here.
  }
}

function SortRow({
  schema,
  sort,
  taken,
  inactive,
  dragging,
  actions,
  onGripDown,
  onGripMove,
  onGripUp,
  onGripCancel,
  onGripKey,
  setRow,
}: {
  schema: DatabaseSchema
  sort: ViewSort
  /** Properties other sorts use, which this one cannot switch to. */
  taken: ReadonlySet<string>
  inactive: boolean
  dragging: boolean
  actions: ViewActions
  onGripDown: (event: ReactPointerEvent<HTMLButtonElement>, id: string) => void
  onGripMove: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onGripUp: () => void
  onGripCancel: () => void
  onGripKey: (event: ReactKeyboardEvent<HTMLButtonElement>, id: string) => void
  setRow: (id: string, element: HTMLLIElement | null) => void
}) {
  const t = useT()
  const property = inactive ? undefined : usablePropertyOf(schema, sort.propertyId)
  const spec = specOf(property?.type)
  const descending = sort.direction === "desc"
  return (
    <li
      ref={(element) => setRow(sort.id, element)}
      data-sort-id={sort.id}
      data-inactive={property ? undefined : ""}
      className={cn("flex items-center gap-1 rounded-md py-0.5", dragging && "bg-frame-hover opacity-70")}
    >
      <button
        type="button"
        data-sort-grip=""
        aria-label={t("NotesEditor", "DatabaseSortReorder")}
        aria-description={t("NotesEditor", "DatabaseSortReorderHint")}
        onPointerDown={(event) => onGripDown(event, sort.id)}
        onPointerMove={onGripMove}
        onPointerUp={onGripUp}
        onPointerCancel={onGripCancel}
        onKeyDown={(event) => onGripKey(event, sort.id)}
        className="grid shrink-0 cursor-grab touch-none place-items-center rounded-md p-1 text-ink-3 outline-none hover:bg-frame-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-accent active:cursor-grabbing"
      >
        <AppIcon name="grip-vertical" size={14} />
      </button>
      {property ? (
        <>
          <PropertyMenu
            properties={pickableProperties(schema).filter((other) => other.id === property.id || !taken.has(other.id))}
            onPick={(next) => {
              if (next.id !== property.id) actions.editSort(sort.id, { propertyId: next.id })
            }}
          >
            <Button
              variant="outline"
              aria-label={t("NotesEditor", "DatabaseSortProperty")}
              icon={spec ? <AppIcon name={spec.icon} size={14} className="text-ink-3" /> : undefined}
              className="min-w-0 flex-1 justify-start font-normal"
            >
              <span className="truncate">{propertyLabel(property, t)}</span>
            </Button>
          </PropertyMenu>
          <Menu>
            <MenuTrigger asChild>
              <Button
                variant="outline"
                aria-label={t("NotesEditor", "DatabaseSortDirection")}
                trailing={<AppIcon name="chevron-down" size={13} className="text-ink-3" />}
                className="shrink-0 justify-between font-normal"
              >
                <span>{t("NotesEditor", descending ? "DatabaseSortDescending" : "DatabaseSortAscending")}</span>
              </Button>
            </MenuTrigger>
            <MenuContent align="end" className="w-[160px]">
              <MenuCheckItem checked={!descending} onSelect={() => actions.editSort(sort.id, { direction: "asc" })}>
                {t("NotesEditor", "DatabaseSortAscending")}
              </MenuCheckItem>
              <MenuCheckItem checked={descending} onSelect={() => actions.editSort(sort.id, { direction: "desc" })}>
                {t("NotesEditor", "DatabaseSortDescending")}
              </MenuCheckItem>
            </MenuContent>
          </Menu>
        </>
      ) : (
        <span className="min-w-0 flex-1 truncate px-2 text-[13.5px] text-ink-3">{t("NotesEditor", "DatabasePropertyUnavailable")}</span>
      )}
      <IconButton icon="x" iconSize={14} label={t("NotesEditor", "DatabaseSortRemove")} onClick={() => actions.deleteSort(sort.id)} className="p-1" />
    </li>
  )
}

export function SortEditor({
  schema,
  sorts,
  inactiveIds,
  actions,
  onClose,
}: {
  schema: DatabaseSchema
  sorts: readonly ViewSort[]
  inactiveIds: ReadonlySet<string>
  actions: ViewActions
  onClose: () => void
}) {
  const t = useT()
  const rows = useRef(new Map<string, HTMLLIElement>())
  const press = useRef<{ id: string; from: number; moved: boolean; startY: number } | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const refocus = useRef<string | null>(null)
  const ids = sorts.map((sort) => sort.id)
  const order = drag ? moveId(ids, drag.id, drag.target) : ids
  const byId = new Map(sorts.map((sort) => [sort.id, sort]))
  const taken = new Set(sorts.flatMap((sort) => (sort.propertyId === undefined ? [] : [sort.propertyId])))

  const stop = useRef<(() => void) | null>(null)
  const endPress = () => {
    press.current = null
    stop.current?.()
    stop.current = null
    setDrag(null)
  }
  useEffect(() => () => stop.current?.(), [])

  const onGripDown = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (event.button !== 0) return
    capture(event.currentTarget, event.pointerId)
    press.current = { id, from: ids.indexOf(id), moved: false, startY: event.clientY }
    // Escape ends the drag before the popover sees it, so the panel stays open.
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== "Escape") return
      key.preventDefault()
      key.stopPropagation()
      endPress()
    }
    window.addEventListener("keydown", onKey, true)
    stop.current = () => window.removeEventListener("keydown", onKey, true)
  }
  const onGripMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = press.current
    if (!current || (event.buttons & 1) === 0) return
    if (!current.moved && Math.abs(event.clientY - current.startY) < 4) return
    current.moved = true
    const middles = ids.map((id) => {
      const box = rows.current.get(id)?.getBoundingClientRect()
      return box ? box.top + box.height / 2 : 0
    })
    setDrag({ id: current.id, target: sortDropIndex(middles, current.from, event.clientY) })
  }
  const onGripUp = () => {
    const current = press.current
    const target = drag?.target
    endPress()
    if (current?.moved && target !== undefined && target !== current.from) actions.moveSort(current.id, afterIdFor(ids, current.id, target))
  }
  const onGripKey = (event: ReactKeyboardEvent<HTMLButtonElement>, id: string) => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0
    if (step === 0) return
    event.preventDefault()
    const from = ids.indexOf(id)
    const to = from + step
    if (to < 0 || to >= ids.length) return
    refocus.current = id
    actions.moveSort(id, afterIdFor(ids, id, to))
  }

  // A focused node that moves in the list loses focus in Chromium, so the moved grip takes it back.
  const orderKey = order.join(",")
  useLayoutEffect(() => {
    const id = refocus.current
    if (id === null) return
    refocus.current = null
    rows.current.get(id)?.querySelector<HTMLElement>("[data-sort-grip]")?.focus()
  }, [orderKey])

  const unsorted = pickableProperties(schema).filter((property) => !taken.has(property.id))
  return (
    <div className="flex flex-col gap-1 p-0.5">
      <ul className="m-0 flex list-none flex-col p-0">
        {order.map((id) => {
          const sort = byId.get(id)
          return sort ? (
            <SortRow
              key={id}
              schema={schema}
              sort={sort}
              taken={taken}
              inactive={inactiveIds.has(id)}
              dragging={drag?.id === id}
              actions={actions}
              onGripDown={onGripDown}
              onGripMove={onGripMove}
              onGripUp={onGripUp}
              onGripCancel={endPress}
              onGripKey={onGripKey}
              setRow={(rowId, element) => {
                if (element) rows.current.set(rowId, element)
                else rows.current.delete(rowId)
              }}
            />
          ) : null
        })}
      </ul>
      <PropertyMenu properties={unsorted} onPick={(property) => void actions.addSort(property.id)}>
        <Button variant="ghost" size="sm" icon={<AppIcon name="plus" size={14} />} className="justify-start text-ink-3">
          {t("NotesEditor", "DatabaseSortAdd")}
        </Button>
      </PropertyMenu>
      <Button
        variant="danger"
        size="sm"
        icon={<AppIcon name="trash-2" size={14} />}
        onClick={() => {
          actions.clearSorts()
          onClose()
        }}
        className="justify-start"
      >
        {t("NotesEditor", "DatabaseSortDelete")}
      </Button>
    </div>
  )
}
