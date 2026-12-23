/** The header row of a table: one cell per column with its menu, resize edge and drag, then the "+" that adds a column. */

import { memo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { Tooltip } from "@/components/ui/tooltip"
import { Menu, MenuTrigger } from "@/components/ui/menu"
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import { specOf } from "../model/registry"
import type { Property, View } from "../model/schema"
import { emptyAfterConversion } from "../view/newRow"
import { AddPropertyPanel } from "./AddPropertyPanel"
import { askChangeType } from "./ask-change-type"
import { ADD_COLUMN_WIDTH, clampWidth, propertyLabel, reorderTarget, slotLeft, type InsertPlace } from "./column-edits"
import { ColumnMenuContent } from "./ColumnMenu"
import { capture, DRAG_THRESHOLD, useEscapeWatch } from "./escape-watch"
import type { ColumnActions } from "./use-column-actions"

/** What the header needs to write; absent when the table cannot be edited. */
export interface HeaderEditing {
  view: View
  rows: readonly DatabaseRow[]
  actions: ColumnActions
  /** Adds a filter on the property and opens it. */
  onFilter?: (property: Property) => void
  /** Groups the view by a property, or lifts its grouping with null. */
  onGroup?: (propertyId: string | null) => void
}

interface DragState {
  readonly id: string
  readonly from: number
  readonly dx: number
  readonly target: number
}

function HeaderCell({
  property,
  index,
  columns,
  widths,
  editing,
  rowRef,
  drag,
  onDrag,
  onLiveWidths,
  tinted,
  onSelectColumn,
  endRule,
}: {
  tinted: boolean
  onSelectColumn: ((columnId: string) => void) | undefined
  /** The last column draws its right rule too, since the add column or empty space follows it. */
  endRule: boolean
  property: Property
  index: number
  columns: readonly Property[]
  widths: readonly number[]
  editing: HeaderEditing | null
  rowRef: RefObject<HTMLDivElement | null>
  drag: DragState | null
  onDrag: (next: DragState | null) => void
  onLiveWidths: (next: Readonly<Record<string, number>> | null) => void
}) {
  const t = useT()
  const spec = specOf(property.type)
  const isTitle = property.type === "title"
  const width = widths[index]
  const named = (property.name ?? "").trim() !== ""
  const name = propertyLabel(property, t)
  const about = property.description?.trim() || undefined

  const [open, setOpen] = useState(false)
  // What is typed in the menu's name field, shown in the header as it is typed.
  const [typed, setTyped] = useState<string | null>(null)
  const typedName = open && typed !== null ? typed.trim() : null
  const shownName = typedName === null || typedName === "" ? name : typedName
  const [insert, setInsert] = useState<"left" | "right" | null>(null)
  const escape = useEscapeWatch()
  const draft = useRef<string | null>(null)
  const opensField = useRef(false)
  const press = useRef<{ startX: number; wasOpen: boolean; moved: boolean; target: number } | null>(null)
  const resizing = useRef<{ startX: number; startWidth: number; width: number } | null>(null)

  const dragging = drag?.id === property.id
  const cellClass = cn(
    "relative flex h-[36px] shrink-0 items-center gap-1.5 overflow-hidden border-b border-line-grid px-2.5 text-[13px] font-medium text-ink-3",
    (index < columns.length - 1 || endRule) && "border-r",
    editing && "hover:bg-frame-hover hover:text-ink",
    dragging && "z-20 bg-canvas opacity-80",
    // Over the values, which end at the right edge.
    property.type === "number" && "justify-end",
    tinted && "bg-accent/10 text-ink",
  )
  const label = (
    <>
      {spec ? <AppIcon name={spec.icon} size={14} className="shrink-0" /> : null}
      <span className={cn("truncate", !named && typedName === null && "text-ink-3")}>{shownName}</span>
    </>
  )

  if (!editing) {
    return (
      <Tooltip label={about ? name : ""} detail={about} side="bottom">
        <div
          role="columnheader"
          data-column-id={property.id}
          aria-description={about}
          style={{ width }}
          onMouseDown={(event) => {
            if (!event.shiftKey || event.button !== 0 || !onSelectColumn) return
            event.preventDefault()
            onSelectColumn(property.id)
          }}
          className={cellClass}
        >
          {label}
        </div>
      </Tooltip>
    )
  }
  const { actions, view, rows, onFilter, onGroup } = editing

  const commitName = () => {
    const next = draft.current
    draft.current = null
    if (next !== null && next.trim() !== (property.name ?? "").trim()) actions.rename(property.id, next.trim())
  }
  const onOpenChange = (next: boolean) => {
    setOpen(next)
    setTyped(null)
    if (next) {
      draft.current = null
      opensField.current = false
    } else {
      commitName()
    }
  }
  /** Returns whether a dialog took over, so the menu does not hand focus back. */
  const changeType = (type: string): boolean => {
    const count = emptyAfterConversion(rows, property, type)
    if (count === 0) {
      actions.changeType(property.id, type)
      return false
    }
    void askChangeType(t, type, count).then((ok) => {
      if (ok) actions.changeType(property.id, type)
    })
    return true
  }
  const place: InsertPlace | null =
    insert === "right" ? { afterPropertyId: property.id } : insert === "left" ? (index > 0 ? { afterPropertyId: columns[index - 1].id } : { atStart: true }) : null

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    // The menu opens on release, so a drag from the cell is not a click; the menu's own open-on-press is skipped.
    event.preventDefault()
    // Shift+click selects the column's cells; a plain click is the menu's.
    if (event.shiftKey && onSelectColumn) {
      onSelectColumn(property.id)
      return
    }
    capture(event.currentTarget, event.pointerId)
    press.current = { startX: event.clientX, wasOpen: open, moved: false, target: index }
    escape.watch(cancelPress)
  }
  const cancelPress = () => {
    press.current = null
    escape.stop()
    onDrag(null)
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = press.current
    if (!current || isTitle || (event.buttons & 1) === 0) return
    const dx = event.clientX - current.startX
    if (!current.moved && Math.abs(dx) < DRAG_THRESHOLD) return
    current.moved = true
    const x = event.clientX - (rowRef.current?.getBoundingClientRect().left ?? 0)
    current.target = reorderTarget(widths, index, x, columns[0]?.type === "title" ? 1 : 0)
    onDrag({ id: property.id, from: index, dx, target: current.target })
  }
  const onPointerUp = () => {
    const current = press.current
    press.current = null
    escape.stop()
    if (!current) return
    if (current.moved) {
      onDrag(null)
      if (current.target !== index) actions.reorder(property.id, current.target)
    } else if (!current.wasOpen) {
      onOpenChange(true)
    }
  }

  /** Every column's width with this one at `own`, so the others keep theirs once the columns stop sharing the room. */
  const fixed = (own: number) => Object.fromEntries(columns.map((column, at) => [column.id, at === index ? own : widths[at]]))

  const onResizeDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    capture(event.currentTarget, event.pointerId)
    resizing.current = { startX: event.clientX, startWidth: width, width }
    escape.watch(cancelResize)
  }
  const cancelResize = () => {
    resizing.current = null
    escape.stop()
    onLiveWidths(null)
  }
  const onResizeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = resizing.current
    if (!current || (event.buttons & 1) === 0) return
    current.width = clampWidth(current.startWidth + event.clientX - current.startX)
    onLiveWidths(fixed(current.width))
  }
  const onResizeUp = () => {
    const current = resizing.current
    resizing.current = null
    escape.stop()
    if (current && current.width !== current.startWidth) actions.resize(fixed(current.width))
    onLiveWidths(null)
  }

  return (
    <>
      <Popover open={insert !== null} onOpenChange={(next) => {
        if (!next) setInsert(null)
      }}>
        <PopoverAnchor asChild>
          <div
            role="columnheader"
            data-column-id={property.id}
            style={{ width, transform: drag && dragging ? `translateX(${String(drag.dx)}px)` : undefined }}
            className={cellClass}
          >
            <Menu open={open} onOpenChange={onOpenChange}>
              <Tooltip label={about ? name : ""} detail={about} side="bottom">
                <MenuTrigger asChild>
                  <button
                    type="button"
                    aria-description={about}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={cancelPress}
                    onLostPointerCapture={cancelPress}
                    className={cn(
                      "flex h-full min-w-0 flex-1 touch-none items-center gap-1.5 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
                      property.type === "number" && "justify-end",
                    )}
                  >
                    {label}
                  </button>
                </MenuTrigger>
              </Tooltip>
              <ColumnMenuContent
                property={property}
                view={view}
                actions={actions}
                draft={draft}
                commitName={commitName}
                onType={setTyped}
                onNameEnter={commitName}
                onChangeType={changeType}
                onInsert={setInsert}
                onGroup={onGroup}
                onFilter={onFilter ? () => onFilter(property) : undefined}
                opensField={opensField}
              />
            </Menu>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={t("NotesEditor", "DatabaseColumnResize")}
              onPointerDown={onResizeDown}
              onPointerMove={onResizeMove}
              onPointerUp={onResizeUp}
              onPointerCancel={cancelResize}
              onLostPointerCapture={cancelResize}
              className="absolute inset-y-0 right-0 z-10 w-2.5 cursor-col-resize touch-none hover:bg-accent"
            />
          </div>
        </PopoverAnchor>
        <PopoverContent label={t("NotesEditor", "DatabaseAddProperty")} className="scroll-thin overflow-y-auto">
          {place ? (
            <AddPropertyPanel
              onCreate={(newName, type) => {
                actions.insert(place, newName, type)
                setInsert(null)
              }}
            />
          ) : null}
        </PopoverContent>
      </Popover>
    </>
  )
}

/** The least room the add button needs to show its name in every language. */
const ADD_LABEL_ROOM = 190

function AddColumn({ lastId, actions, width, labelled }: { lastId: string | null; actions: ColumnActions; width: number; labelled: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <div role="presentation" style={{ width }} className={cn("flex h-[36px] shrink-0 items-center border-b border-line-grid", labelled ? "px-1" : "justify-center")}>
      <Popover open={open} onOpenChange={setOpen}>
        {/* Below the button: above it the hint covers the New button over the table's right end. */}
        {labelled ? (
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" icon={<AppIcon name="plus" size={14} />} className="px-1.5 font-normal text-ink-3">
              {t("NotesEditor", "DatabaseAddProperty")}
            </Button>
          </PopoverTrigger>
        ) : (
          <Tooltip label={t("NotesEditor", "DatabaseAddProperty")} side="bottom">
            <PopoverTrigger asChild>
              <IconButton icon="plus" iconSize={14} label={t("NotesEditor", "DatabaseAddProperty")} className="p-1" />
            </PopoverTrigger>
          </Tooltip>
        )}
        <PopoverContent align={labelled ? "start" : "end"} label={t("NotesEditor", "DatabaseAddProperty")} className="scroll-thin overflow-y-auto">
          <AddPropertyPanel
            onCreate={(name, type) => {
              actions.insert(lastId === null ? { atStart: true } : { afterPropertyId: lastId }, name, type)
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}

export const HeaderStrip = memo(function HeaderStrip({
  columns,
  widths,
  total,
  fill = 0,
  labelled = false,
  editing,
  onLiveWidths,
  tinted,
  onSelectColumn,
}: {
  /** The columns a range of cells runs through. */
  tinted?: ReadonlySet<string>
  onSelectColumn?: (columnId: string) => void
  columns: readonly Property[]
  widths: readonly number[]
  total: number
  /** Empty width after the add column, so the header rule runs to the table block's edge. */
  fill?: number
  /** Names the add button when it has the room, as in a table with no rows. */
  labelled?: boolean
  editing: HeaderEditing | null
  onLiveWidths: (next: Readonly<Record<string, number>> | null) => void
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const named = labelled && editing !== null && ADD_COLUMN_WIDTH + fill >= ADD_LABEL_ROOM

  return (
    <div ref={rowRef} role="row" aria-rowindex={1} style={{ width: total + (editing ? ADD_COLUMN_WIDTH : 0) + fill }} className="relative flex">
      {columns.map((property, index) => (
        <HeaderCell
          key={property.id}
          property={property}
          index={index}
          columns={columns}
          widths={widths}
          editing={editing}
          rowRef={rowRef}
          drag={drag}
          onDrag={setDrag}
          tinted={tinted?.has(property.id) === true}
          onSelectColumn={onSelectColumn}
          onLiveWidths={onLiveWidths}
          endRule={editing !== null || fill > 0}
        />
      ))}
      {editing ? <AddColumn lastId={columns[columns.length - 1]?.id ?? null} actions={editing.actions} width={ADD_COLUMN_WIDTH + (named ? fill : 0)} labelled={named} /> : null}
      {fill > 0 && !named ? <div aria-hidden style={{ width: fill }} className="shrink-0 border-b border-line-grid" /> : null}
      {drag ? (
        <div aria-hidden style={{ left: slotLeft(widths, drag.from, drag.target) }} className="pointer-events-none absolute inset-y-0 z-30 w-0.5 bg-accent" />
      ) : null}
    </div>
  )
})
