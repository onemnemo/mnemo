/** The grid of a table view: a sticky header strip over the rows of every group as one windowed list. */

import { memo, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type KeyboardEvent, type FocusEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { IconButton } from "@/components/ui/icon-button"
import { useT } from "@/i18n/useT"
import { isMac } from "@/keybinds/chord"
import { NoteScrollerContext } from "@/lib/scroller-context"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import { specOf } from "../model/registry"
import type { DatabaseSchema, Property, View } from "../model/schema"
import { groupPropertyOf, type ViewGroupResult } from "../view/engine"
import { CellView, OptionPill } from "./CellView"
import { optionOf } from "./option-tint"
import { columnWidth } from "./column-width"
import { cellId, IDLE, indexOfActive, reduceGridKey, scrollToReveal, type GridEffect, type GridLayout, type GridState } from "./grid-keys"
import { TitleEditor } from "./TitleEditor"
import { findVerticalScroller, ROW_HEIGHT, useWindowedRows } from "./use-window"

const GROUP_ROW = ROW_HEIGHT

type Entry =
  | { readonly kind: "group"; readonly key: string; readonly group: ViewGroupResult; readonly collapsed: boolean }
  | { readonly kind: "row"; readonly key: string; readonly row: DatabaseRow }

function entriesOf(groups: readonly ViewGroupResult[], collapsed: ReadonlySet<string>): Entry[] {
  const entries: Entry[] = []
  for (const group of groups) {
    const grouped = group.key !== "all"
    const isCollapsed = grouped && collapsed.has(group.key)
    if (grouped) entries.push({ kind: "group", key: `g:${group.key}`, group, collapsed: isCollapsed })
    if (isCollapsed) continue
    for (const row of group.rows) entries.push({ kind: "row", key: `${group.key}:${row.noteId}`, row })
  }
  return entries
}

function HeaderCell({ property, width, last }: { property: Property; width: number; last: boolean }) {
  const t = useT()
  const spec = specOf(property.type)
  const named = (property.name ?? "").trim() !== ""
  return (
    <div
      role="columnheader"
      style={{ width }}
      className={cn(
        "flex h-[34px] shrink-0 items-center gap-1.5 overflow-hidden border-b border-line px-2 text-[13px] font-medium text-ink-3",
        !last && "border-r",
      )}
    >
      {spec ? <AppIcon name={spec.icon} size={14} className="shrink-0" /> : null}
      <span className="truncate">{named ? property.name : spec ? t("NotesEditor", spec.labelKey) : ""}</span>
    </div>
  )
}

interface RowProps {
  row: DatabaseRow
  columns: readonly Property[]
  widths: readonly number[]
  locale: string
  showIcon: boolean
  gridId: string
  /** The column of this row's active cell, or null. */
  activeColumn: string | null
  editing: boolean
  seed: string | null
  onCellDown: (rowId: string, columnId: string) => void
  onEditStart: (rowId: string) => void
  onDraft: (value: string) => void
  onEditBlur: () => void
  onOpen: (rowId: string) => void
}

const Row = memo(function Row({
  row,
  columns,
  widths,
  locale,
  showIcon,
  gridId,
  activeColumn,
  editing,
  seed,
  onCellDown,
  onEditStart,
  onDraft,
  onEditBlur,
  onOpen,
}: RowProps) {
  const t = useT()
  return (
    <div role="row" data-row-id={row.noteId} style={{ height: ROW_HEIGHT }} className="group/row flex hover:bg-frame-hover">
      {columns.map((property, index) => {
        const isTitle = property.type === "title"
        const active = activeColumn === property.id
        return (
          <div
            key={property.id}
            id={cellId(gridId, row.noteId, property.id)}
            role="gridcell"
            aria-selected={active || undefined}
            data-active={active ? "" : undefined}
            data-column-id={property.id}
            style={{ width: widths[index] }}
            onMouseDown={() => onCellDown(row.noteId, property.id)}
            onDoubleClick={isTitle ? () => onEditStart(row.noteId) : undefined}
            className={cn(
              "flex shrink-0 items-center gap-1.5 overflow-hidden border-b border-line px-2 text-[15px] text-ink",
              index < columns.length - 1 && "border-r",
              active && "outline-2 -outline-offset-2 outline-solid outline-accent",
            )}
          >
            {isTitle && active && editing ? (
              <TitleEditor initial={seed ?? row.title} seeded={seed !== null} onChange={onDraft} onBlur={onEditBlur} />
            ) : (
              <>
                <CellView row={row} property={property} locale={locale} showIcon={showIcon} />
                {isTitle ? (
                  <IconButton
                    icon="maximize-2"
                    iconSize={14}
                    label={t("NotesEditor", "DatabaseRowOpen")}
                    tabIndex={-1}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={() => onOpen(row.noteId)}
                    className={cn(
                      "ml-auto p-1 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100",
                      active && "opacity-100",
                    )}
                  />
                ) : null}
              </>
            )}
          </div>
        )
      })}
    </div>
  )
})

function GroupLabel({ group, property }: { group: ViewGroupResult; property: Property | undefined }) {
  const t = useT()
  if (group.key === "check:true" || group.key === "check:false") {
    return <OptionPill name={t("NotesEditor", group.key === "check:true" ? "DatabaseChecked" : "DatabaseUnchecked")} color={undefined} />
  }
  const option = group.key.startsWith("opt:") && property ? optionOf(property, group.key.slice(4)) : undefined
  if (option?.name) return <OptionPill name={option.name} color={option.color} />
  return <OptionPill name={t("NotesEditor", "DatabaseGroupNone")} color={undefined} />
}

function GroupRow({
  group,
  collapsed,
  property,
  width,
  onToggle,
}: {
  group: ViewGroupResult
  collapsed: boolean
  property: Property | undefined
  width: number
  onToggle: (key: string) => void
}) {
  const t = useT()
  return (
    <div
      role="row"
      data-group-key={group.key}
      style={{ height: GROUP_ROW, width }}
      className="flex border-b border-line hover:bg-frame-hover"
    >
      <div role="gridcell" className="flex items-center gap-1.5 pl-0.5">
      <IconButton
        icon={collapsed ? "chevron-right" : "chevron-down"}
        iconSize={14}
        label={t("NotesEditor", collapsed ? "DatabaseGroupExpand" : "DatabaseGroupCollapse")}
        aria-expanded={!collapsed}
        className="p-1"
        onClick={() => onToggle(group.key)}
      />
      <GroupLabel group={group} property={property} />
      <span className="text-[13px] tabular-nums text-ink-3">{group.rows.length}</span>
      </div>
    </div>
  )
}

export function TableGrid({
  schema,
  view,
  groups,
  label,
  columns,
  collapsed,
  onToggleGroup,
  locale,
  editable,
  onSetTitle,
  onOpenRow,
}: {
  schema: DatabaseSchema
  view: View
  groups: readonly ViewGroupResult[]
  /** The accessible name of the table. */
  label: string
  columns: readonly Property[]
  collapsed: ReadonlySet<string>
  onToggleGroup: (groupKey: string) => void
  locale: string
  editable: boolean
  onSetTitle: (noteId: string, title: string) => void
  onOpenRow: (noteId: string) => void
}) {
  const gridId = useId()
  const gridRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const sidewaysRef = useRef<HTMLDivElement>(null)
  const provided = useContext(NoteScrollerContext)

  const widths = useMemo(() => columns.map((property) => columnWidth(view, property.id, property.type)), [columns, view])
  const total = useMemo(() => widths.reduce((sum, width) => sum + width, 0), [widths])
  const groupProperty = useMemo(() => groupPropertyOf(view, schema), [view, schema])
  const showIcon = view.showIcon !== false

  const entries = useMemo(() => entriesOf(groups, collapsed), [groups, collapsed])
  const { start, end } = useWindowedRows(entries.length, bodyRef)

  // The state lives in a ref as well, so two keys in one frame each see the other's result.
  const [grid, setGridState] = useState<GridState>(IDLE)
  const [seed, setSeed] = useState<string | null>(null)
  const stateRef = useRef(grid)
  const draft = useRef("")
  const setGrid = useCallback((next: GridState) => {
    stateRef.current = next
    setGridState(next)
  }, [])

  const layout = useMemo<GridLayout>(() => {
    const rowIds: string[] = []
    for (const entry of entries) if (entry.kind === "row") rowIds.push(entry.row.noteId)
    return {
      rowIds,
      columnIds: columns.map((property) => property.id),
      titleColumnId: columns.find((property) => property.type === "title")?.id ?? null,
      editable,
    }
  }, [entries, columns, editable])
  const layoutRef = useRef(layout)
  layoutRef.current = layout

  const entryIndexOf = useMemo(() => {
    const indexes = new Map<string, number>()
    entries.forEach((entry, index) => {
      if (entry.kind === "row" && !indexes.has(entry.row.noteId)) indexes.set(entry.row.noteId, index)
    })
    return indexes
  }, [entries])
  const titleOf = useMemo(() => {
    const titles = new Map<string, string>()
    for (const entry of entries) if (entry.kind === "row") titles.set(entry.row.noteId, entry.row.title)
    return titles
  }, [entries])
  const titleOfRef = useRef(titleOf)
  titleOfRef.current = titleOf
  // Rows before each entry, so a window start maps to a row index with group headers left out.
  const rowsBefore = useMemo(() => {
    const counts = [0]
    for (const entry of entries) counts.push(counts[counts.length - 1] + (entry.kind === "row" ? 1 : 0))
    return counts
  }, [entries])
  const startRef = useRef({ start, rowsBefore })
  startRef.current = { start, rowsBefore }
  const layoutNow = useCallback(
    (): GridLayout => ({ ...layoutRef.current, startRow: startRef.current.rowsBefore[startRef.current.start] ?? 0 }),
    [],
  )
  // The stored title of the row being edited, to tell an edit from none.
  const original = useRef("")

  // Ends an edit by writing the draft, the way leaving the field does.
  const finishEdit = useCallback(
    (next: GridState) => {
      const current = stateRef.current
      setGrid(next)
      if (!current.editing || !current.active) return
      const title = draft.current.trim()
      if (title !== original.current.trim()) onSetTitle(current.active.rowId, title)
    },
    [onSetTitle, setGrid],
  )

  // A row that collapsed, was filtered out or was trashed takes the active cell with it, and its draft is written.
  useEffect(() => {
    if (stateRef.current.active && !indexOfActive(stateRef.current, layout)) finishEdit(IDLE)
  }, [layout, finishEdit])

  const runEffects = useCallback(
    (effects: readonly GridEffect[], previous: GridState) => {
      for (const effect of effects) {
        if (effect.kind === "edit") {
          original.current = titleOfRef.current.get(previous.active?.rowId ?? "") ?? ""
          draft.current = effect.seed ?? original.current
          setSeed(effect.seed)
        } else if (effect.kind === "commit") {
          const rowId = previous.active?.rowId
          const title = draft.current.trim()
          if (rowId !== undefined && title !== original.current.trim()) onSetTitle(rowId, title)
        } else if (effect.kind === "open") {
          onOpenRow(effect.rowId)
        }
      }
    },
    [onSetTitle, onOpenRow],
  )

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // A button inside the grid, the group toggle say, keeps its own keys.
    if (event.target !== event.currentTarget && !(event.target instanceof HTMLInputElement)) return
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    const previous = stateRef.current
    const result = reduceGridKey(
      previous,
      {
        key: event.key,
        shift: event.shiftKey,
        primary: isMac ? event.metaKey : event.ctrlKey,
        other: event.altKey || (isMac ? event.ctrlKey : event.metaKey),
      },
      layoutNow(),
    )
    if (!result.handled) {
      // Tab out of the last cell while editing: the edit ends and the key goes on.
      if (previous.editing && !result.state.editing) finishEdit(result.state)
      // Escape with nothing active lets go of focus, so the grid does not hold the key for good.
      if (event.key === "Escape") gridRef.current?.blur()
      return
    }
    event.preventDefault()
    event.stopPropagation()
    setGrid(result.state)
    runEffects(result.effects, previous)
    if (previous.editing && !result.state.editing) gridRef.current?.focus()
  }

  const onCellDown = useCallback(
    (rowId: string, columnId: string) => {
      const current = stateRef.current
      if (current.active?.rowId === rowId && current.active.columnId === columnId) return
      finishEdit({ active: { rowId, columnId }, editing: false })
    },
    [finishEdit],
  )

  const onEditStart = useCallback(
    (rowId: string) => {
      if (!layoutRef.current.editable) return
      const titleColumn = layoutRef.current.titleColumnId
      if (titleColumn === null) return
      original.current = titleOfRef.current.get(rowId) ?? ""
      draft.current = original.current
      setSeed(null)
      setGrid({ active: { rowId, columnId: titleColumn }, editing: true })
    },
    [setGrid],
  )

  const onDraft = useCallback((value: string) => {
    draft.current = value
  }, [])

  const onEditBlur = useCallback(() => {
    const current = stateRef.current
    if (current.editing) finishEdit({ ...current, editing: false })
  }, [finishEdit])

  const openRow = useCallback(
    (rowId: string) => {
      // The button took focus with the click; the keys belong to the grid, at this row.
      const titleColumn = layoutRef.current.titleColumnId
      if (titleColumn !== null) setGrid({ active: { rowId, columnId: titleColumn }, editing: false })
      gridRef.current?.focus()
      onOpenRow(rowId)
    },
    [onOpenRow, setGrid],
  )

  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    // Only a keyboard arrival picks a cell; a click or a refocus from script leaves the grid as it is.
    if (event.target !== event.currentTarget || stateRef.current.active) return
    let keyboard = false
    try {
      keyboard = event.currentTarget.matches(":focus-visible")
    } catch {
      keyboard = false
    }
    if (!keyboard) return
    setGrid(reduceGridKey(stateRef.current, { key: "ArrowDown", shift: false, primary: false, other: false }, layoutNow()).state)
  }

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
    setGrid(IDLE)
  }

  const position = indexOfActive(grid, layout)
  const activeEntry = position ? entryIndexOf.get(layout.rowIds[position.row]) : undefined
  const activeRowId = position ? layout.rowIds[position.row] : null
  const activeColumnId = position ? layout.columnIds[position.column] : null

  // The row may not be mounted, so its place comes from its index and the row height.
  useLayoutEffect(() => {
    if (activeEntry === undefined || position === null) return
    const body = bodyRef.current
    if (!body) return
    const scroller = provided?.current ?? findVerticalScroller(body)
    if (scroller) {
      const bodyTop = body.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
      const next = scrollToReveal(bodyTop + activeEntry * ROW_HEIGHT, ROW_HEIGHT, scroller.scrollTop, scroller.clientHeight, ROW_HEIGHT)
      if (next !== scroller.scrollTop) scroller.scrollTop = next
    }
    const sideways = sidewaysRef.current
    if (sideways) {
      const left = widths.slice(0, position.column).reduce((sum, width) => sum + width, 0)
      const next = scrollToReveal(left, widths[position.column], sideways.scrollLeft, sideways.clientWidth)
      if (next !== sideways.scrollLeft) {
        sideways.scrollLeft = next
        if (headRef.current) headRef.current.scrollLeft = next
      }
    }
    // The grid scrolls for a new active cell only, not for a window or width change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRowId, activeColumnId, activeEntry])

  const onSideways = useCallback((event: { currentTarget: HTMLElement }) => {
    if (headRef.current) headRef.current.scrollLeft = event.currentTarget.scrollLeft
  }, [])

  // The row being edited stays mounted wherever the window is, so its draft is not lost.
  const keepEntry = grid.editing && activeEntry !== undefined && (activeEntry < start || activeEntry >= end) ? activeEntry : null
  const spacer = (count: number): CSSProperties => ({ height: count * ROW_HEIGHT })
  const activeMounted = activeEntry !== undefined && ((activeEntry >= start && activeEntry < end) || activeEntry === keepEntry)
  const activeDescendant = activeMounted && activeRowId && activeColumnId ? cellId(gridId, activeRowId, activeColumnId) : undefined

  const segments: [number, number][] = keepEntry === null ? [[start, end]] : keepEntry < start ? [[keepEntry, keepEntry + 1], [start, end]] : [[start, end], [keepEntry, keepEntry + 1]]
  const renderEntry = (entry: Entry) =>
              entry.kind === "group" ? (
                <GroupRow
                  key={entry.key}
                  group={entry.group}
                  collapsed={entry.collapsed}
                  property={groupProperty}
                  width={total}
                  onToggle={onToggleGroup}
                />
              ) : (
                <Row
                  key={entry.key}
                  row={entry.row}
                  columns={columns}
                  widths={widths}
                  locale={locale}
                  showIcon={showIcon}
                  gridId={gridId}
                  activeColumn={activeRowId === entry.row.noteId ? activeColumnId : null}
                  editing={grid.editing && activeRowId === entry.row.noteId}
                  seed={grid.editing && activeRowId === entry.row.noteId ? seed : null}
                  onCellDown={onCellDown}
                  onEditStart={onEditStart}
                  onDraft={onDraft}
                  onEditBlur={onEditBlur}
                  onOpen={openRow}
                />
              )

  // Flat and keyed, so a row that moves between the window and the kept slot is the same element.
  const nodes: ReactNode[] = []
  let cursor = 0
  segments.forEach(([from, to], at) => {
    nodes.push(<div key={`gap${String(at)}`} aria-hidden style={spacer(from - cursor)} />)
    for (let index = from; index < to; index++) nodes.push(renderEntry(entries[index]))
    cursor = to
  })
  nodes.push(<div key="tail" aria-hidden style={spacer(entries.length - cursor)} />)

  return (
    <div
      ref={gridRef}
      role="grid"
      tabIndex={0}
      aria-label={label}
      aria-rowcount={entries.length + 1}
      aria-activedescendant={activeDescendant}
      data-database-table
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onBlur={onBlur}
      className="relative outline-none"
    >
      <div ref={headRef} role="rowgroup" className="sticky top-0 z-10 overflow-hidden bg-canvas">
        <div role="row" style={{ width: total }} className="flex">
          {columns.map((property, index) => (
            <HeaderCell key={property.id} property={property} width={widths[index]} last={index === columns.length - 1} />
          ))}
        </div>
      </div>
      <div ref={sidewaysRef} className="scroll-thin overflow-x-auto" onScroll={onSideways}>
        <div ref={bodyRef} role="rowgroup" data-database-body style={{ width: total }}>
          {nodes}
        </div>
      </div>
    </div>
  )
}
