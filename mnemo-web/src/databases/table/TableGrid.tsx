/** The grid of a table view: a sticky header strip over the rows of every group as one windowed list. */

import { memo, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type KeyboardEvent, type FocusEvent, type MouseEvent, type ClipboardEvent } from "react"
import { flushSync } from "react-dom"

import { Checkbox } from "@/components/ui/checkbox"
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu"
import { IconButton } from "@/components/ui/icon-button"
import { useT } from "@/i18n/useT"
import { isComposingKey } from "@/lib/composing"
import { openExternally } from "@/lib/external"
import { NoteOverhangContext, NoteScrollerContext } from "@/lib/scroller-context"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import { read } from "../model/registry"
import { columnWidthOf, reachOf, reachStyle, useContentEnd } from "../reach"
import { useScrollEdges } from "../scroll-edges"
import type { DatabaseSchema, Property, View } from "../model/schema"
import { GroupHeader } from "../layout/GroupHeader"
import { useKeyMenu } from "../layout/use-key-menu"
import { groupPropertyOf, type ViewGroupResult } from "../view/engine"
import { newRowCells, newRowClear } from "../view/newRow"
import { CellEditingContext, type EditorClose, type EditorCommit } from "./cell-editing"
import { CellEditor } from "./CellEditor"
import { cellKeyAction, editKindOf, keyInputOf, type CellKeyAction } from "./cell-keys"
import { CellView } from "./CellView"
import { freezeGroups } from "./frozen-groups"
import { linkTarget } from "./link-target"
import { ADD_COLUMN_WIDTH } from "./column-edits"
import { columnVar, EMPTY_TITLE_WIDTH, sharedWidths, TAIL_VAR } from "./column-width"
import { cellId, collapsed as collapsedRange, IDLE, indexOfActive, isMultiCell, positionAt, rangeBetween, rangeOf, reduceGridKey, rowIndexOf, sameCell, scrollToReveal, type GridEffect, type GridLayout, type GridPosition, type GridState } from "./grid-keys"
import { FooterRow } from "./FooterRow"
import { HeaderStrip, type HeaderEditing } from "./HeaderStrip"
import { NewRowLine } from "./NewRowLine"
import { GUTTER_WIDTH, RowGutter } from "./RowGutter"
import { RowMenuItems } from "./RowMenu"
import { groupAcceptsDrops, type DragItem, type RowMove } from "./row-drag"
import type { RowOps } from "./row-menu"
import { extendRange, headerState, toggleAll, toggleId } from "./row-select"
import { isTextTarget } from "./history-keys"
import { TitleEditor } from "./TitleEditor"
import { useRowDrag } from "./use-row-drag"
import { toast } from "@/stores/toast"

import { CELLS_FORMAT, holdsBlock, parseTsv, readCells, writeClipboard } from "./clipboard"
import { planClear, planFill, planPaste, rangeCopy, type PlanInput } from "./range-plan"
import { columnAtOffset, columnOffsets, rangeRects } from "./range-geometry"
import { RowMenuBody } from "./row-menu-body"
import { useRowHover } from "./use-row-hover"
import { useSidewaysSync } from "./use-sideways-sync"
import { findVerticalScroller, HEADER_HEIGHT, ROW_HEIGHT, useWindowedRows } from "./use-window"

const NO_COLUMNS: ReadonlySet<string> = new Set()
/** How close to an edge a drag starts to scroll, the most it moves in one step, and how often. */
const SCROLL_EDGE = 36
const SCROLL_STEP = 24
const AUTO_SCROLL_MS = 30

/** How far to scroll for a pointer at `at` in a span: faster the nearer to or past the edge, 0 away from both. */
function edgeStep(at: number, from: number, to: number): number {
  const into = at < from + SCROLL_EDGE ? at - (from + SCROLL_EDGE) : at > to - SCROLL_EDGE ? at - (to - SCROLL_EDGE) : 0
  return Math.sign(into) * Math.ceil((Math.min(Math.abs(into), SCROLL_EDGE) / SCROLL_EDGE) * SCROLL_STEP)
}

type Entry =
  | { readonly kind: "group"; readonly key: string; readonly group: ViewGroupResult; readonly collapsed: boolean }
  | { readonly kind: "row"; readonly key: string; readonly row: DatabaseRow; readonly groupKey: string }
  | { readonly kind: "new"; readonly key: string; readonly groupKey: string }
  | { readonly kind: "footer"; readonly key: string; readonly groupKey: string; readonly values: Readonly<Record<string, number | null>> }

function entriesOf(groups: readonly ViewGroupResult[], collapsed: ReadonlySet<string>, extras: { newLine: boolean; footer: boolean }): Entry[] {
  const entries: Entry[] = []
  for (const group of groups) {
    const grouped = group.key !== "all"
    const isCollapsed = grouped && collapsed.has(group.key)
    if (grouped) entries.push({ kind: "group", key: `g:${group.key}`, group, collapsed: isCollapsed })
    if (isCollapsed) continue
    for (const row of group.rows) entries.push({ kind: "row", key: `${group.key}:${row.noteId}`, row, groupKey: group.key })
    if (extras.newLine) entries.push({ kind: "new", key: `n:${group.key}`, groupKey: group.key })
    if (extras.footer) entries.push({ kind: "footer", key: `f:${group.key}`, groupKey: group.key, values: group.calcs })
  }
  return entries
}

interface RowProps {
  row: DatabaseRow
  groupKey: string
  /** The row's place in the whole table, the column names counted, since only the rows near the screen are drawn. */
  rowIndex: number
  columns: readonly Property[]
  locale: string
  showIcon: boolean
  /** Draws the empty strip after the last column, so the row's rule runs as far as the header's. */
  tail: boolean
  gridId: string
  /** The column of this row's active cell, or null. */
  activeColumn: string | null
  editing: boolean
  seed: string | null
  /** Where the caret goes in the title field, from the point it was clicked; null selects the title. */
  caret: number | null
  hovered: boolean
  selected: boolean
  /** Open in the side peek. */
  peeked: boolean
  dragging: boolean
  onHover: (rowId: string) => void
  onLeave: (rowId: string) => void
  onCellDown: (cell: GridPosition, event: MouseEvent<HTMLDivElement>) => void
  onCellClick: (cell: GridPosition, event: MouseEvent<HTMLDivElement>) => void
  onEditStart: (cell: GridPosition, typed: string) => void
  onDraft: (value: string) => void
  onEditBlur: () => void
  onOpen: (rowId: string, groupKey: string) => void
}

const Row = memo(function Row({
  row,
  groupKey,
  rowIndex,
  columns,
  locale,
  showIcon,
  tail,
  gridId,
  activeColumn,
  editing,
  seed,
  caret,
  hovered,
  selected,
  peeked,
  dragging,
  onHover,
  onLeave,
  onCellDown,
  onCellClick,
  onEditStart,
  onDraft,
  onEditBlur,
  onOpen,
}: RowProps) {
  const t = useT()
  return (
    <div
      role="row"
      aria-rowindex={rowIndex}
      data-row-id={row.noteId}
      data-peeked={peeked ? "" : undefined}
      aria-selected={selected || undefined}
      style={{ height: ROW_HEIGHT }}
      onPointerEnter={() => onHover(row.noteId)}
      onPointerLeave={() => onLeave(row.noteId)}
      className={cn(
        "group/row flex",
        selected ? "bg-accent-wash" : peeked ? "bg-frame-active" : hovered ? "bg-frame-hover" : "hover:bg-frame-hover",
        dragging && "opacity-50",
      )}
    >
      {columns.map((property, index) => {
        const isTitle = property.type === "title"
        const active = activeColumn === property.id
        const cell: GridPosition = { rowId: row.noteId, groupKey, columnId: property.id }
        return (
          <div
            key={property.id}
            id={cellId(gridId, groupKey, row.noteId, property.id)}
            role="gridcell"
            aria-selected={active || undefined}
            data-active={active ? "" : undefined}
            data-column-id={property.id}
            style={{ width: `var(${columnVar(index)})` }}
            onMouseDown={(event) => onCellDown(cell, event)}
            onClick={(event) => onCellClick(cell, event)}
            onDoubleClick={() => onEditStart(cell, "")}
            className={cn(
              "relative flex shrink-0 items-center gap-1.5 overflow-hidden border-b border-line-grid px-2.5 text-[15px] text-ink",
              (index < columns.length - 1 || tail) && "border-r",
              property.type === "number" && "justify-end",
              active && "outline-2 -outline-offset-2 outline-accent",
            )}
          >
            {isTitle && active && editing ? (
              <TitleEditor initial={seed ?? row.title} seeded={seed !== null} caret={caret} onChange={onDraft} onBlur={onEditBlur} />
            ) : (
              <>
                <CellView row={row} property={property} locale={locale} showIcon={showIcon} />
                {isTitle ? (
                  // Lies over the end of the title, so the box it stands in is opaque.
                  <span
                    className={cn(
                      "absolute top-1/2 right-1 flex -translate-y-1/2 rounded-md border border-line bg-canvas opacity-0 group-hover/row:opacity-100",
                      (active || hovered) && "opacity-100",
                    )}
                  >
                    <IconButton
                      icon="maximize-2"
                      iconSize={14}
                      label={t("NotesEditor", "DatabaseRowOpen")}
                      tabIndex={-1}
                      onMouseDown={(event) => event.stopPropagation()}
                      onClick={() => onOpen(row.noteId, groupKey)}
                      className="p-1"
                    />
                  </span>
                ) : null}
              </>
            )}
          </div>
        )
      })}
      {tail ? <div aria-hidden style={{ width: `var(${TAIL_VAR})` }} className="shrink-0 border-b border-line-grid" /> : null}
    </div>
  )
})

export function TableGrid({
  databaseId,
  schema,
  view,
  groups,
  noMatches = false,
  label,
  columns,
  collapsed,
  onToggleGroup,
  onSetAllGroups,
  locale,
  editable,
  onSetTitle,
  onOpenRow,
  peeked,
  headerEditing,
  ops,
  selection,
  onSelectionChange,
  onMoveRow,
  onCreateRow,
  pendingEdit,
  awaitingRow,
  onEditStarted,
  floatingBar,
}: {
  databaseId: string
  schema: DatabaseSchema
  view: View
  groups: readonly ViewGroupResult[]
  /** A filter or a search left out every row, which a text under the table says. */
  noMatches?: boolean
  /** The accessible name of the table. */
  label: string
  columns: readonly Property[]
  collapsed: ReadonlySet<string>
  onToggleGroup: (groupKey: string) => void
  /** Collapses every group, or opens every one. */
  onSetAllGroups: (collapse: boolean) => void
  locale: string
  editable: boolean
  onSetTitle: (noteId: string, title: string) => void
  onOpenRow: (noteId: string) => void
  /** The row open in the side peek, when it was opened from this view. */
  peeked: string | null
  /** What the header writes with; null leaves it plain. */
  headerEditing: HeaderEditing | null
  /** What the row controls do; null leaves the table without them. */
  ops: RowOps | null
  selection: ReadonlySet<string>
  onSelectionChange: (next: ReadonlySet<string>) => void
  onMoveRow: (move: RowMove) => void
  /** A row at the end of a group, from a new-row line or a group header. */
  onCreateRow: (groupKey: string) => void
  /** A row made a moment ago whose title starts editing once it is in the list. */
  pendingEdit: string | null
  /** A row was asked for and has not come back yet: the grid takes focus and keeps what is typed meanwhile. */
  awaitingRow: boolean
  onEditStarted: () => void
  /** The selection bar, drawn over the column names once the one above the table has scrolled away. */
  floatingBar?: ReactNode
}) {
  const t = useT()
  const gridId = useId()
  const cellEditing = useContext(CellEditingContext)
  const cellEditingRef = useRef(cellEditing)
  cellEditingRef.current = cellEditing
  const gridRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const sidewaysRef = useRef<HTMLDivElement>(null)
  const { follow: followBody, onBodyScroll: onSideways, onHeadScroll } = useSidewaysSync(headRef, sidewaysRef)
  const provided = useContext(NoteScrollerContext)

  // The text column's width, and how far past it a table wider than the column may run.
  const [gridWidth, setGridWidth] = useState(0)
  const [reach, setReach] = useState(0)
  const addWidth = headerEditing ? ADD_COLUMN_WIDTH : 0
  const empty = !noMatches && groups.every((group) => group.rows.length === 0)
  // Every column's width while an edge is dragged, until the host has stored them. The others stay where they are.
  const [liveWidths, setLiveWidths] = useState<Readonly<Record<string, number>> | null>(null)
  const widths = useMemo(() => {
    const shared = sharedWidths(columns, view, gridWidth === 0 ? null : gridWidth - addWidth, reach)
    if (empty && columns.length === 1 && view.widths?.[columns[0].id] === undefined) shared[0] = Math.min(shared[0], EMPTY_TITLE_WIDTH)
    return columns.map((property, index) => liveWidths?.[property.id] ?? shared[index])
  }, [columns, view, gridWidth, addWidth, reach, liveWidths, empty])
  const total = useMemo(() => widths.reduce((sum, width) => sum + width, 0), [widths])
  const offsets = useMemo(() => columnOffsets(widths), [widths])
  const [sidewaysEl, setSidewaysEl] = useState<HTMLDivElement | null>(null)
  const setSideways = useCallback((el: HTMLDivElement | null) => {
    sidewaysRef.current = el
    setSidewaysEl(el)
  }, [])
  useScrollEdges(sidewaysEl, [headRef])
  // The add column and the space after it are part of the table's width, so the rules run to the text column's edge.
  const fill = Math.max(0, gridWidth - total - addWidth)
  const wide = gridWidth > 0 && total + addWidth > gridWidth
  const tail = addWidth + fill
  useContentEnd(gridRef.current, wide ? Math.min(reach, total + tail - gridWidth) : 0)
  const widthVars = useMemo(
    () => Object.fromEntries([...widths.map((width, index) => [columnVar(index), `${String(width)}px`]), [TAIL_VAR, `${String(tail)}px`]]) as CSSProperties,
    [widths, tail],
  )
  const groupProperty = useMemo(() => groupPropertyOf(view, schema), [view, schema])
  const showIcon = view.showIcon !== false

  const canEdit = ops !== null
  const canEditRef = useRef(canEdit)
  canEditRef.current = canEdit
  const anyCalc = columns.some((property) => view.calcs?.[property.id] !== undefined)
  // While a cell editor is open the rows hold their order and place, so the edited row does not move away.
  const [frozen, setFrozen] = useState<readonly ViewGroupResult[] | null>(null)
  const groupsRef = useRef(groups)
  groupsRef.current = groups
  const shownGroups = useMemo(
    () => (frozen && cellEditing ? freezeGroups(frozen, groups, cellEditing.rows) : groups),
    [frozen, groups, cellEditing],
  )
  // Under every group an empty footer would only be a gap. The column menu has Calculate too.
  const isGrouped = shownGroups.some((group) => group.key !== "all")
  const entries = useMemo(
    () => entriesOf(shownGroups, collapsed, { newLine: canEdit, footer: anyCalc || (canEdit && !isGrouped) }),
    [shownGroups, collapsed, canEdit, anyCalc, isGrouped],
  )
  const { start, end } = useWindowedRows(entries.length, bodyRef)

  // The state lives in a ref as well, so two keys in one frame each see the other's result.
  const [grid, setGridState] = useState<GridState>(IDLE)
  const [seed, setSeed] = useState<string | null>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const stateRef = useRef(grid)
  const draft = useRef("")
  const setGrid = useCallback((next: GridState) => {
    stateRef.current = next
    setGridState(next)
    // However an edit ends, the rows it held in place are let go.
    if (!next.editing) setFrozen(null)
  }, [])

  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const layout = useMemo<GridLayout>(() => {
    const rows = entries.filter((entry) => entry.kind === "row")
    return {
      rowIds: rows.map((entry) => entry.row.noteId),
      groupKeys: rows.map((entry) => entry.groupKey),
      columnIds: columns.map((property) => property.id),
      titleColumnId: columns.find((property) => property.type === "title")?.id ?? null,
      editable,
    }
  }, [entries, columns, editable])
  const layoutRef = useRef(layout)
  layoutRef.current = layout

  const rowEntries = useMemo(() => entries.flatMap((entry, index) => (entry.kind === "row" ? [index] : [])), [entries])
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
  const rowOf = useMemo(() => {
    const rows = new Map<string, DatabaseRow>()
    for (const entry of entries) if (entry.kind === "row") rows.set(entry.row.noteId, entry.row)
    return rows
  }, [entries])
  const rowOfRef = useRef(rowOf)
  rowOfRef.current = rowOf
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
  // The cell a row was opened from, so it is active again when focus comes back from the peek.
  const openedFrom = useRef<GridPosition | null>(null)
  // The stored title of the row being edited, to tell an edit from none.
  const original = useRef("")

  const [menuRow, setMenuRow] = useState<{ rowId: string; groupKey: string } | null>(null)
  const focusGrid = useCallback(() => gridRef.current?.focus({ preventScroll: true }), [])
  const { opened: menuOpened, onMenuClosed } = useKeyMenu(focusGrid)
  // The gutter hangs left of the table; where the note has less room than it needs, the add button gives way and the handle and box stay whole.
  const [narrow, setNarrow] = useState(false)
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  const anchor = useRef<string | null>(null)
  const allRowIds = useMemo(() => [...new Set(shownGroups.flatMap((group) => group.rows.map((row) => row.noteId)))], [shownGroups])

  const selectRow = useCallback(
    (rowId: string, shift: boolean) => {
      const next = shift ? extendRange(selectionRef.current, layoutRef.current.rowIds, anchor.current, rowId) : toggleId(selectionRef.current, rowId)
      anchor.current = rowId
      onSelectionChange(next)
    },
    [onSelectionChange],
  )

  // A click on the handle ticks the row as well as opening its menu, unless it is part of a selection already.
  const openRowMenu = useCallback(
    (rowId: string, groupKey: string) => {
      if (!selectionRef.current.has(rowId)) {
        anchor.current = rowId
        onSelectionChange(new Set([rowId]))
      }
      setMenuRow({ rowId, groupKey })
    },
    [onSelectionChange],
  )

  const onGutterMenu = useCallback(
    (rowId: string | null, groupKey: string) => (rowId === null ? setMenuRow(null) : openRowMenu(rowId, groupKey)),
    [openRowMenu],
  )

  const dragItems = useMemo<DragItem[]>(
    () =>
      entries.map((entry): DragItem =>
        entry.kind === "group"
          ? { kind: "group", key: entry.group.key }
          : entry.kind === "row"
            ? { kind: "row", id: entry.row.noteId, groupKey: entry.groupKey }
            : { kind: "edge" },
      ),
    [entries],
  )
  const crossGroups = groupAcceptsDrops(groupProperty)
  const dropOptions = useMemo(() => ({ collapsed, crossGroups }), [collapsed, crossGroups])
  const scrollerOf = useCallback(() => provided?.current ?? findVerticalScroller(bodyRef.current), [provided])
  const { hover, onEnter: onHover, onLeave: leaveHover, onMove: onPointerMove, clear: clearHover } = useRowHover(scrollerOf)
  const [menuTarget, setMenuTarget] = useState<string | null>(null)
  const { drag, begin } = useRowDrag({
    bodyRef,
    items: dragItems,
    options: dropOptions,
    scroller: scrollerOf,
    onDrop: onMoveRow,
    onClick: openRowMenu,
  })

  const [scrolledPast, setScrolledPast] = useState(false)
  const floats = floatingBar != null && floatingBar !== false
  useLayoutEffect(() => {
    const scroller = floats ? scrollerOf() : null
    if (!scroller) {
      setScrolledPast(false)
      return
    }
    const measure = () => {
      const grid = gridRef.current?.getBoundingClientRect()
      if (grid) setScrolledPast(grid.top < scroller.getBoundingClientRect().top)
    }
    measure()
    scroller.addEventListener("scroll", measure, { passive: true })
    window.addEventListener("resize", measure)
    return () => {
      scroller.removeEventListener("scroll", measure)
      window.removeEventListener("resize", measure)
    }
  }, [floats, scrollerOf])

  const editorCommit = useRef<EditorCommit>({ current: null }).current
  const columnsRef = useRef(columns)
  columnsRef.current = columns
  const propertyOf = useCallback((columnId: string) => columnsRef.current.find((property) => property.id === columnId), [])
  const overhang = useContext(NoteOverhangContext)
  useLayoutEffect(() => {
    const measure = () => {
      const grid = gridRef.current?.getBoundingClientRect()
      if (!grid || grid.width === 0) return
      setGridWidth(Math.floor(columnWidthOf(gridRef.current!)))
      setReach(reachOf(gridRef.current!))
      const edge = scrollerOf()?.getBoundingClientRect().left ?? 0
      setNarrow(grid.left - edge < GUTTER_WIDTH)
    }
    measure()
    window.addEventListener("resize", measure)
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
    if (gridRef.current) observer?.observe(gridRef.current)
    return () => {
      window.removeEventListener("resize", measure)
      observer?.disconnect()
    }
  }, [scrollerOf, overhang])

  // Ends an edit by writing the draft, the way leaving the field does.
  const finishEdit = useCallback(
    (next: GridState) => {
      const current = stateRef.current
      const pending = editorCommit.current
      editorCommit.current = null
      setGrid(next)
      pending?.()
      if (!current.editing || !current.active) return
      if (current.active.columnId !== layoutRef.current.titleColumnId) return
      const title = draft.current.trim()
      if (title !== original.current.trim()) onSetTitle(current.active.rowId, title)
    },
    [onSetTitle, setGrid, editorCommit],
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
          setCaret(null)
        } else if (effect.kind === "commit" || effect.kind === "cancel") {
          // Escape keeps what was typed: an edit has no cancel.
          const pending = editorCommit.current
          editorCommit.current = null
          pending?.()
          const active = previous.active
          if (!active || active.columnId !== layoutRef.current.titleColumnId) continue
          const title = draft.current.trim()
          if (title !== original.current.trim()) onSetTitle(active.rowId, title)
        } else if (effect.kind === "open") {
          openedFrom.current = previous.active
          onOpenRow(effect.rowId)
        } else if (effect.kind === "tick" && canEditRef.current) {
          anchor.current = effect.rowId
          onSelectionChange(toggleId(selectionRef.current, effect.rowId))
        }
      }
    },
    [onSetTitle, onOpenRow, onSelectionChange, editorCommit],
  )

  /** What a row added below the last shown one starts with: what "+ New" gives in that row's group. */
  const newRowOf = () => {
    const last = entriesRef.current.findLast((entry) => entry.kind === "row")
    const groupKey = last?.kind === "row" ? last.groupKey : "all"
    const cells = newRowCells(view, schema, groupKey)
    return { cells, clear: newRowClear(view, schema, groupKey, cells) }
  }
  const planInput = (): PlanInput => ({
    databaseId,
    checkWords: { yes: t("NotesEditor", "DatabaseCheckYes"), no: t("NotesEditor", "DatabaseCheckNo") },
    rowIds: layoutRef.current.rowIds,
    columnIds: layoutRef.current.columnIds,
    rowOf: (id) => rowOfRef.current.get(id),
    propertyOf,
    locale,
  })

  // A pasted block, selected once the table shows it.
  const pasted = useRef<{ rowIds: readonly string[]; groupKey?: string; columnIds: readonly string[]; state: GridState } | null>(null)
  const [pasteCount, setPasteCount] = useState(0)

  /** The range a clipboard command acts on: the range, or the active cell. Null while a field is open or when nothing is active. */
  const clipboardRange = () => (stateRef.current.editing ? null : rangeOf(stateRef.current, layoutRef.current))

  const onCopy = (event: ClipboardEvent<HTMLDivElement>, cut: boolean) => {
    // A control inside the grid, or a menu portaled out of it, keeps its own clipboard. Ticked rows are the view's to copy.
    if (event.target !== event.currentTarget || selectionRef.current.size > 0) return
    const range = clipboardRange()
    if (!range || !event.clipboardData) return
    event.preventDefault()
    writeClipboard(event.clipboardData, rangeCopy(range, planInput()))
    if (cut && layoutRef.current.editable && cellEditingRef.current) void cellEditingRef.current.writes.applyPlan(planClear(range, planInput(), layoutRef.current.titleColumnId), "cut")
  }

  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const intoTable = stateRef.current.editing && isTextTarget(event.target) && holdsBlock(event.clipboardData)
    if (event.target !== event.currentTarget && !intoTable) return
    if (!layoutRef.current.editable || !cellEditingRef.current) return
    if (intoTable) {
      finishEdit({ ...stateRef.current, editing: false })
      gridRef.current?.focus({ preventScroll: true })
    }
    const range = clipboardRange()
    if (!range) return
    event.preventDefault()
    event.stopPropagation()
    const copied = readCells(event.clipboardData?.getData(CELLS_FORMAT) ?? "") ?? undefined
    const text = event.clipboardData?.getData("text/plain") ?? ""
    if (!copied && text === "") {
      toast.warning(t("NotesEditor", "DatabasePasteNothing"))
      return
    }
    const values = copied ? copied.rows.map((row) => row.map((cell) => cell.text)) : parseTsv(text)
    const plan = planPaste(values, range, { ...planInput(), newRow: newRowOf() }, copied)
    const state = stateRef.current
    const { rowIds, groupKeys, columnIds } = layoutRef.current
    void cellEditingRef.current.writes.applyPlan(plan, "paste").then((done) => {
      if (!done || !plan.extent) return
      pasted.current = {
        rowIds: [...rowIds.slice(range.rowFrom, range.rowFrom + plan.extent.rows), ...done.created],
        groupKey: groupKeys?.[range.rowFrom],
        columnIds: columnIds.slice(range.columnFrom, range.columnFrom + plan.extent.columns),
        state,
      }
      setPasteCount((count) => count + 1)
    })
  }

  // WebKit treats copy and cut as disabled with nothing selected unless the page cancels these first.
  useEffect(() => {
    const element = gridRef.current
    if (!element) return
    const allow = (event: Event) => {
      if (clipboardRange()) event.preventDefault()
    }
    element.addEventListener("beforecopy", allow)
    element.addEventListener("beforecut", allow)
    return () => {
      element.removeEventListener("beforecopy", allow)
      element.removeEventListener("beforecut", allow)
    }
  }, [])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Keys typed while a new row is on its way wait for its title field.
    if (awaitingRef.current && event.target === event.currentTarget && !isComposingKey(event)) {
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey
      if (plain && event.key.length === 1) {
        event.preventDefault()
        event.stopPropagation()
        typedWhileWaiting.current += event.key
        return
      }
      if (plain && event.key === "Backspace") {
        event.preventDefault()
        event.stopPropagation()
        typedWhileWaiting.current = typedWhileWaiting.current.slice(0, -1)
        return
      }
    }
    // Unless an edit is open, Escape lets go of the ticked rows.
    if (
      event.key === "Escape" &&
      selectionRef.current.size > 0 &&
      !stateRef.current.editing &&
      event.target instanceof Node &&
      event.currentTarget.contains(event.target)
    ) {
      event.preventDefault()
      event.stopPropagation()
      onSelectionChange(new Set())
      return
    }
    // The menu key and Shift+F10 open the active row's menu, since the gutter is out of the tab order.
    if (
      ops &&
      event.target === event.currentTarget &&
      !stateRef.current.editing &&
      stateRef.current.active &&
      (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))
    ) {
      event.preventDefault()
      event.stopPropagation()
      menuOpened()
      // The menu hangs on the row, which may have been scrolled out of the drawn ones.
      const entry = activeEntry === undefined ? undefined : entries[activeEntry]
      if (activeEntry !== undefined) revealRef.current(activeEntry)
      if (entry?.kind === "row") setMenuRow({ rowId: entry.row.noteId, groupKey: entry.groupKey })
      return
    }
    const idle = stateRef.current
    if (event.target === event.currentTarget && !idle.editing && idle.active && !awaitingRef.current) {
      const property = propertyOf(idle.active.columnId)
      // An input method starts its text with this key, so the field opens now and takes the composition.
      if (isComposingKey(event)) {
        const kind = editKindOf(property)
        if (layoutRef.current.editable && (property?.type === "title" || kind === "field")) {
          const { active } = idle
          flushSync(() => onEditStart(active, "", null, true))
        }
        return
      }
      const multi = rangeOf(stateRef.current, layoutRef.current)
      const keyInput = keyInputOf(event)
      // Ctrl+D fills a range down; on one cell it duplicates the row. With rows ticked the view duplicates those.
      const duplicates = keyInput.primary && !keyInput.shift && !keyInput.other && event.key.toLowerCase() === "d"
      if (duplicates && !isMultiCell(multi) && ops && selectionRef.current.size === 0) {
        event.preventDefault()
        event.stopPropagation()
        ops.duplicate(idle.active.rowId)
        return
      }
      if (isMultiCell(multi) && multi && selectionRef.current.size === 0 && layoutRef.current.editable && cellEditingRef.current) {
        const clearKey = !keyInput.primary && !keyInput.other && (event.key === "Delete" || event.key === "Backspace")
        if (clearKey || duplicates) {
          event.preventDefault()
          event.stopPropagation()
          void cellEditingRef.current.writes.applyPlan(
            clearKey ? planClear(multi, planInput(), layoutRef.current.titleColumnId) : planFill(multi, planInput()),
            clearKey ? "clear" : "fill",
          )
          return
        }
      }
      // With rows ticked, Delete is for the rows and not for the active cell. The view takes it.
      if (selectionRef.current.size > 0 && !keyInput.primary && !keyInput.other && !keyInput.shift && (event.key === "Delete" || event.key === "Backspace")) return
      // A held Delete that has just trashed the ticked rows must not go on to the active cell.
      if (event.repeat && (event.key === "Delete" || event.key === "Backspace")) return
      const action = cellKeyAction(property, keyInput, layoutRef.current.editable && cellEditingRef.current !== null)
      // A held key ticks a checkbox once.
      const held = event.repeat && action?.kind === "toggle"
      if (held || (action && runCellAction(action, idle.active))) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
    }
    // A button inside the grid, the group toggle say, keeps its own keys.
    if (event.target !== event.currentTarget && !(event.target instanceof HTMLInputElement)) return
    // A menu or panel opened from the header portals out of the grid but still bubbles through it.
    if (event.target instanceof Node && !event.currentTarget.contains(event.target)) return
    if (isComposingKey(event)) return
    const previous = stateRef.current
    const result = reduceGridKey(previous, keyInputOf(event), layoutNow())
    // A held key ticks the row once.
    if (event.repeat && result.effects.some((effect) => effect.kind === "tick")) {
      event.preventDefault()
      return
    }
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
    if ((result.state.anchor || result.state.all) && selectionRef.current.size > 0) selectionChangeRef.current(new Set())
    runEffects(result.effects, previous)
    if (previous.editing && !result.state.editing) gridRef.current?.focus({ preventScroll: true })
  }

  // A press that became a drag or a Shift+click leaves a click behind, which must not open a menu.
  const swallowClick = useRef(false)
  // A cell that became active without the table scrolling to it.
  const quiet = useRef<GridPosition | null>(null)
  const endDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => endDrag.current?.(), [])
  const offsetsRef = useRef<number[]>([])
  offsetsRef.current = offsets
  const selectionChangeRef = useRef(onSelectionChange)
  selectionChangeRef.current = onSelectionChange

  /** Makes a range: the ticked rows go, since the two are exclusive. */
  const setRange = useCallback(
    (next: GridState) => {
      finishEdit(next)
      if ((next.anchor || next.all) && selectionRef.current.size > 0) selectionChangeRef.current(new Set())
    },
    [finishEdit],
  )

  useEffect(() => {
    const block = pasted.current
    if (!block) return
    const from = rowIndexOf(layout, { rowId: block.rowIds[0], groupKey: block.groupKey })
    // Only a block that stayed together is selected: after a sort moved it, a rectangle would hold other rows.
    if (from < 0 || !block.rowIds.every((id, index) => layout.rowIds[from + index] === id)) {
      if (block.rowIds.every((id) => layout.rowIds.includes(id))) pasted.current = null
      return
    }
    pasted.current = null
    if (stateRef.current !== block.state) return
    const active = { ...positionAt(layout, from, 0), columnId: block.columnIds[0] }
    quiet.current = active
    setRange(rangeBetween({ ...positionAt(layout, from + block.rowIds.length - 1, 0), columnId: block.columnIds[block.columnIds.length - 1] }, active))
  }, [layout, pasteCount, setRange])

  /** The cell under a pointer, from index math over the body's box rather than the DOM, so it works over rows the window has not mounted. */
  const cellAt = useCallback(
    (clientX: number, clientY: number): GridPosition | null => {
      const body = bodyRef.current
      if (!body) return null
      const box = body.getBoundingClientRect()
      const entry = Math.min(Math.max(Math.floor((clientY - box.top) / ROW_HEIGHT), 0), entriesRef.current.length - 1)
      // A header or footer under the pointer takes the nearest row above it, else below.
      let at = entry
      while (at >= 0 && entriesRef.current[at]?.kind !== "row") at--
      if (at < 0) {
        at = entry
        while (at < entriesRef.current.length && entriesRef.current[at]?.kind !== "row") at++
      }
      const found = entriesRef.current[at]
      const column = columnAtOffset(offsetsRef.current, clientX - box.left)
      if (found?.kind !== "row" || column < 0) return null
      return { rowId: found.row.noteId, groupKey: found.groupKey, columnId: layoutRef.current.columnIds[column] }
    },
    [],
  )

  /** The boxes a drag scrolls inside: the note below the sticky header, and the table's own width. Null where nothing has a size. */
  const scrollEdges = useCallback(() => {
    const outer = scrollerOf()?.getBoundingClientRect()
    const header = headRef.current?.getBoundingClientRect()
    const inner = sidewaysRef.current?.getBoundingClientRect()
    return {
      view: outer && outer.height > 0 ? { top: Math.max(outer.top, header?.bottom ?? outer.top), bottom: outer.bottom } : null,
      sideways: inner && inner.width > 0 ? { left: inner.left, right: inner.right } : null,
    }
  }, [scrollerOf])

  /** A pointer past an edge picks the last cell in view, not one out of sight. */
  const clampToView = useCallback(
    (x: number, y: number): [number, number] => {
      const { view: shown, sideways } = scrollEdges()
      return [
        sideways ? Math.min(Math.max(x, sideways.left + 1), sideways.right - 1) : x,
        shown ? Math.min(Math.max(y, shown.top + 1), shown.bottom - 1) : y,
      ]
    },
    [scrollEdges],
  )

  /** Selects whole columns from a Shift+click on their headers; a second one stretches the first. */
  const selectColumn = useCallback(
    (columnId: string) => {
      const last = layoutRef.current.rowIds.length - 1
      if (last < 0) return
      const current = stateRef.current
      const range = rangeOf(current, layoutRef.current)
      const wholeColumns = current.anchor && range && range.rowFrom === 0 && range.rowTo === last
      const active = { ...positionAt(layoutRef.current, 0, 0), columnId }
      quiet.current = active
      setRange({ active, anchor: { ...positionAt(layoutRef.current, last, 0), columnId: wholeColumns ? current.anchor!.columnId : columnId }, editing: false })
      gridRef.current?.focus({ preventScroll: true })
    },
    [setRange],
  )

  const onCellDown = useCallback(
    (pressed: GridPosition, event: MouseEvent<HTMLDivElement>) => {
      // Every press starts afresh: a click an earlier drag left unswallowed must not eat this one.
      swallowClick.current = false
      endDrag.current?.()
      const current = stateRef.current
      const moves = !sameCell(layoutRef.current, current.active, pressed)
      // A pressed cell stays where it is. Scrolling it into view here would move it from under the pointer and lose the click.
      if (moves) quiet.current = pressed
      if (event.button !== 0 || current.editing) {
        if (moves) finishEdit({ active: pressed, editing: false })
        return
      }
      if (event.shiftKey && current.active) {
        const stretched = rangeBetween(current.anchor ?? current.active, pressed)
        if (moves) quiet.current = stretched.active
        setRange(stretched)
        swallowClick.current = true
        event.preventDefault()
        return
      }
      if (moves || current.anchor || current.all) finishEdit({ active: pressed, editing: false })
      let dragged = false
      let at = { x: event.clientX, y: event.clientY }
      let scrolling: number | undefined
      const follow = () => {
        const over = cellAt(...clampToView(at.x, at.y))
        if (!over) return
        if (!dragged && sameCell(layoutRef.current, over, pressed)) return
        if (!dragged) scrolling = window.setInterval(autoScroll, AUTO_SCROLL_MS)
        dragged = true
        window.getSelection()?.removeAllRanges()
        const next = rangeBetween(pressed, over)
        const now = stateRef.current
        if (sameCell(layoutRef.current, now.active, over)) return
        // The drag scrolls at the edges itself; revealing the cell as well would pull the table under the pointer.
        quiet.current = over
        setRange(next)
      }
      // A pointer held still at an edge sends no events, so the scroll runs on its own clock.
      const autoScroll = () => {
        const { view: shown, sideways } = scrollEdges()
        const down = shown ? edgeStep(at.y, shown.top, shown.bottom) : 0
        const right = sideways ? edgeStep(at.x, sideways.left, sideways.right) : 0
        if (down === 0 && right === 0) return
        const vertical = scrollerOf()
        if (vertical) vertical.scrollTop += down
        const wide = sidewaysRef.current
        if (wide) {
          wide.scrollLeft += right
          followBody(wide.scrollLeft)
        }
        follow()
      }
      const move = (pointer: PointerEvent) => {
        if ((pointer.buttons & 1) === 0) return up()
        at = { x: pointer.clientX, y: pointer.clientY }
        follow()
      }
      const up = () => {
        window.clearInterval(scrolling)
        endDrag.current = null
        window.removeEventListener("pointermove", move)
        window.removeEventListener("pointerup", up)
        window.removeEventListener("pointercancel", up)
        if (dragged) swallowClick.current = true
      }
      endDrag.current = up
      window.addEventListener("pointermove", move)
      window.addEventListener("pointerup", up)
      window.addEventListener("pointercancel", up)
    },
    [finishEdit, setRange, cellAt, scrollEdges, clampToView, scrollerOf, followBody],
  )

  // `typed` replaces the stored value, as a key press on the cell does; an empty one starts from the value.
  const onEditStart = useCallback(
    (cell: GridPosition, typed: string, at: number | null = null, replace = false) => {
      if (!layoutRef.current.editable) return
      const current = stateRef.current
      if (current.editing && sameCell(layoutRef.current, current.active, cell)) return
      if (cell.columnId !== layoutRef.current.titleColumnId) {
        const kind = editKindOf(propertyOf(cell.columnId))
        if (kind === "none" || kind === "toggle" || !cellEditingRef.current) return
        finishEdit(current.editing ? { ...current, editing: false } : current)
        // An empty seed opens the field with its value selected.
        setSeed(typed === "" ? (replace ? "" : null) : typed)
        setFrozen(groupsRef.current)
        setGrid({ active: cell, editing: true })
        return
      }
      finishEdit(current.editing ? { ...current, editing: false } : current)
      original.current = titleOfRef.current.get(cell.rowId) ?? ""
      draft.current = typed === "" ? original.current : typed
      setSeed(typed === "" ? null : typed)
      setCaret(typed === "" ? at : null)
      setGrid({ active: cell, editing: true })
    },
    [setGrid, finishEdit, propertyOf],
  )

  const awaitingRef = useRef(awaitingRow)
  awaitingRef.current = awaitingRow
  const typedWhileWaiting = useRef("")
  useLayoutEffect(() => {
    if (!awaitingRow) return
    typedWhileWaiting.current = ""
    gridRef.current?.focus({ preventScroll: true })
  }, [awaitingRow])

  useEffect(() => {
    if (pendingEdit === null || !entryIndexOf.has(pendingEdit)) return
    const { titleColumnId } = layoutRef.current
    if (titleColumnId !== null) onEditStart({ rowId: pendingEdit, columnId: titleColumnId }, typedWhileWaiting.current)
    typedWhileWaiting.current = ""
    onEditStarted()
  }, [pendingEdit, entryIndexOf, onEditStart, onEditStarted])

  // Text that arrives with no key press (dictation, the emoji panel, a touch keyboard) is aimed by the browser at the
  // note's selection, which still sits in the editor. While the grid has focus it is the grid's: it opens the title or is dropped.
  useEffect(() => {
    const onBeforeInput = (event: InputEvent) => {
      const grid = gridRef.current
      if (!grid || document.activeElement !== grid || event.isComposing || event.inputType !== "insertText") return
      if (event.target instanceof Node && grid.contains(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      const text = event.data ?? ""
      if (awaitingRef.current) {
        typedWhileWaiting.current += text
        return
      }
      const current = stateRef.current
      const layoutNowValue = layoutRef.current
      if (text === "" || current.editing || !current.active || !layoutNowValue.editable) return
      const kind = editKindOf(propertyOf(current.active.columnId))
      if (current.active.columnId !== layoutNowValue.titleColumnId && kind !== "field") return
      onEditStart(current.active, text)
    }
    window.addEventListener("beforeinput", onBeforeInput, true)
    return () => window.removeEventListener("beforeinput", onBeforeInput, true)
  }, [onEditStart, propertyOf])

  const closeEditor = useCallback(
    (how: EditorClose) => {
      const current = stateRef.current
      if (!current.editing) return
      if (how === "outside-grid") {
        finishEdit(IDLE)
        return
      }
      const idle = { ...current, editing: false }
      finishEdit(idle)
      // Return in a line of text goes to the cell below, as it does in a title. A picker stays where it is.
      const down = how === "enter" && current.active !== null && editKindOf(propertyOf(current.active.columnId)) === "field"
      if (down || how === "tab" || how === "shift-tab") {
        const moved = reduceGridKey(idle, { key: down ? "ArrowDown" : "Tab", shift: how === "shift-tab", primary: false, other: false }, layoutNow())
        if (moved.handled) setGrid(moved.state)
      }
      // A press on another cell focuses the grid itself; only a key hands focus back.
      if (how !== "outside-cell") gridRef.current?.focus({ preventScroll: true })
    },
    [finishEdit, layoutNow, propertyOf, setGrid],
  )

  const follow = useCallback(
    (rowId: string, columnId: string) => {
      const property = propertyOf(columnId)
      const row = rowOfRef.current.get(rowId)
      if (!property || !row) return
      const cell = read(row, property)
      const target = cell?.kind === "text" ? linkTarget(property.type, cell.value) : null
      if (target) openExternally(target)
    },
    [propertyOf],
  )

  const runCellAction = useCallback(
    (action: CellKeyAction, cell: GridPosition) => {
      const { rowId, columnId } = cell
      const writes = cellEditingRef.current?.writes
      if (action.kind === "edit") onEditStart(cell, action.seed ?? "")
      else if (action.kind === "follow") follow(rowId, columnId)
      else if (action.kind === "toggle") writes?.toggle(rowId, columnId)
      else if (action.kind === "clear") writes?.clear(rowId, columnId)
      return true
    },
    [onEditStart, follow],
  )

  const onCellClick = useCallback(
    (cell: GridPosition, event: MouseEvent<HTMLDivElement>) => {
      const { rowId, columnId } = cell
      if (swallowClick.current) {
        swallowClick.current = false
        return
      }
      if (event.button !== 0 || event.detail > 1) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest("button")) return
      const property = propertyOf(columnId)
      if (target?.closest("[data-cell-link]")) {
        follow(rowId, columnId)
        return
      }
      if (!layoutRef.current.editable) return
      if (property?.type === "title") {
        onEditStart(cell, "", caretFromPoint(event.currentTarget, event.clientX, event.clientY))
        return
      }
      const kind = editKindOf(property)
      // Select, status and date open on a click; a text cell waits for a key or a second click.
      if (kind === "menu" || kind === "date") onEditStart(cell, "")
    },
    [propertyOf, follow, onEditStart],
  )

  // Ticking a row ends a range, as making a range ends the ticks.
  useEffect(() => {
    const current = stateRef.current
    if (selection.size > 0 && (current.anchor || current.all)) setGrid(collapsedRange(current))
  }, [selection, setGrid])

  const onDraft = useCallback((value: string) => {
    draft.current = value
  }, [])

  const onEditBlur = useCallback(() => {
    const current = stateRef.current
    if (current.editing) finishEdit({ ...current, editing: false })
  }, [finishEdit])

  const openRow = useCallback(
    (rowId: string, groupKey: string) => {
      // The button took focus with the click; the keys belong to the grid, at this row.
      const titleColumn = layoutRef.current.titleColumnId
      const next = titleColumn === null ? null : { rowId, groupKey, columnId: titleColumn }
      if (next) setGrid({ active: next, editing: false })
      gridRef.current?.focus({ preventScroll: true })
      // After the focus call, whose own focus event would clear it.
      openedFrom.current = next
      onOpenRow(rowId)
    },
    [onOpenRow, setGrid],
  )

  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    // Focus is the grid's now, so the note's selection moves out of the editor, which would take text meant for a cell.
    window.getSelection()?.removeAllRanges()
    // Coming back from the row that was opened, the cell it was opened from is active again.
    const returning = openedFrom.current
    openedFrom.current = null
    if (returning && !stateRef.current.active && indexOfActive({ active: returning, editing: false }, layoutRef.current)) {
      setGrid({ active: returning, editing: false })
      return
    }
    // Only a keyboard arrival picks a cell; a click or a refocus from script leaves the grid as it is.
    if (stateRef.current.active) return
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
    // Focus moving inside a cell editor or a menu it opened: the editor's panel decides when it closes.
    if (event.target instanceof Node && !event.currentTarget.contains(event.target)) return
    if (event.relatedTarget instanceof Element && event.relatedTarget.closest("[data-database-editor]")?.getAttribute("data-database-editor") === gridId) return
    finishEdit(IDLE)
  }

  const position = indexOfActive(grid, layout)
  const activeEntry = position ? rowEntries[position.row] : undefined
  const activeRowId = position ? layout.rowIds[position.row] : null
  const activeGroupKey = position ? layout.groupKeys?.[position.row] : undefined
  const activeColumnId = position ? layout.columnIds[position.column] : null
  const editorProperty = grid.editing && grid.active && grid.active.columnId !== layout.titleColumnId ? propertyOf(grid.active.columnId) : undefined
  const editorEntry = editorProperty && activeEntry !== undefined ? entries[activeEntry] : undefined
  const editorRow = editorEntry?.kind === "row" ? editorEntry.row : undefined

  // The row may not be mounted, so its place comes from its index and the row height.
  const revealEntry = (entry: number) => {
    const body = bodyRef.current
    const scroller = body ? (provided?.current ?? findVerticalScroller(body)) : null
    if (!body || !scroller) return
    const bodyTop = body.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    const next = scrollToReveal(bodyTop + entry * ROW_HEIGHT, ROW_HEIGHT, scroller.scrollTop, scroller.clientHeight, ROW_HEIGHT)
    if (next !== scroller.scrollTop) scroller.scrollTop = next
  }

  // Stepping in the peek brings its row into view, and focus comes back to that row.
  const revealRef = useRef(revealEntry)
  revealRef.current = revealEntry
  useEffect(() => {
    if (peeked === null || !entryIndexOf.has(peeked)) return
    const from = openedFrom.current
    const columnId = from?.columnId ?? layoutRef.current.titleColumnId
    const groupKey = from?.rowId === peeked ? from.groupKey : undefined
    if (columnId !== null) {
      openedFrom.current = { rowId: peeked, groupKey, columnId }
      const { active, editing } = stateRef.current
      if (active && !editing && active.rowId !== peeked) setGrid({ active: openedFrom.current, editing: false })
    }
    revealRef.current(rowEntries[rowIndexOf(layoutRef.current, { rowId: peeked, groupKey })])
    // Only a step moves the view: a row that changes place under an open peek is left where it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peeked])

  useLayoutEffect(() => {
    if (activeEntry === undefined || position === null) return
    if (stateRef.current.active === quiet.current) {
      // Once only: the same object stays active, and a sort or a new row above it has to be followed.
      quiet.current = null
      return
    }
    revealEntry(activeEntry)
    const sideways = sidewaysRef.current
    if (sideways) {
      const left = widths.slice(0, position.column).reduce((sum, width) => sum + width, 0)
      const next = scrollToReveal(left, widths[position.column], sideways.scrollLeft, sideways.clientWidth)
      if (next !== sideways.scrollLeft) {
        sideways.scrollLeft = next
        followBody(sideways.scrollLeft)
      }
    }
    // The grid scrolls for a new active cell only, not for a window or width change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRowId, activeColumnId, activeEntry])

  // The row being edited stays mounted wherever the window is, so its draft is not lost.
  const keepEntry = grid.editing && activeEntry !== undefined && (activeEntry < start || activeEntry >= end) ? activeEntry : null
  const range = useMemo(() => rangeOf(grid, layout), [grid, layout])
  const rects = useMemo(
    () => (range && isMultiCell(range) ? rangeRects(range, rowEntries, offsets, ROW_HEIGHT) : []),
    [range, rowEntries, offsets],
  )
  const tinted = useMemo(
    () => (range && isMultiCell(range) ? new Set(layout.columnIds.slice(range.columnFrom, range.columnTo + 1)) : NO_COLUMNS),
    [range, layout],
  )
  const inRange = (entry: number) => range !== null && isMultiCell(range) && rowsBefore[entry] >= range.rowFrom && rowsBefore[entry] <= range.rowTo
  const spacer = (count: number): CSSProperties => ({ height: count * ROW_HEIGHT })
  const activeMounted = activeEntry !== undefined && ((activeEntry >= start && activeEntry < end) || activeEntry === keepEntry)
  const activeDescendant = activeMounted && activeRowId && activeColumnId && activeGroupKey !== undefined ? cellId(gridId, activeGroupKey, activeRowId, activeColumnId) : undefined

  const segments: [number, number][] = keepEntry === null ? [[start, end]] : keepEntry < start ? [[keepEntry, keepEntry + 1], [start, end]] : [[start, end], [keepEntry, keepEntry + 1]]
  const gutterOn = drag?.id ?? menuRow?.rowId ?? hover
  const renderEntry = (entry: Entry, index: number) => {
    if (entry.kind === "group") {
      return (
        <GroupHeader
          key={entry.key}
          group={entry.group}
          collapsed={entry.collapsed}
          property={groupProperty}
          width={total + tail}
          editable={canEdit}
          onToggle={onToggleGroup}
          onCreate={onCreateRow}
          onSetAll={onSetAllGroups}
          onEnter={clearHover}
        />
      )
    }
    if (entry.kind === "new") {
      return (
        <div key={entry.key} style={{ height: ROW_HEIGHT }} onPointerEnter={clearHover}>
          <NewRowLine width={total + tail} rowIndex={index + 2} onCreate={() => onCreateRow(entry.groupKey)} />
        </div>
      )
    }
    if (entry.kind === "footer") {
      return (
        <div key={entry.key} style={{ height: ROW_HEIGHT, width: total + tail }} onPointerEnter={clearHover}>
          <FooterRow
            columns={columns}
            view={view}
            values={entry.values}
            locale={locale}
            rowIndex={index + 2}
            onCalculate={headerEditing ? headerEditing.actions.calculate : null}
          />
        </div>
      )
    }
    const id = entry.row.noteId
    const isActive = index === activeEntry
    return (
      <Row
        key={entry.key}
        row={entry.row}
        groupKey={entry.groupKey}
        rowIndex={index + 2}
        columns={columns}
        locale={locale}
        showIcon={showIcon}
        tail={tail > 0}
        gridId={gridId}
        activeColumn={isActive ? activeColumnId : null}
        peeked={peeked === id}
        editing={grid.editing && isActive}
        seed={grid.editing && isActive ? seed : null}
        caret={grid.editing && isActive ? caret : null}
        hovered={gutterOn === id}
        selected={selection.has(id)}
        dragging={drag?.id === id}
        onHover={onHover}
        onLeave={leaveHover}
        onCellDown={onCellDown}
        onCellClick={onCellClick}
        onEditStart={onEditStart}
        onDraft={onDraft}
        onEditBlur={onEditBlur}
        onOpen={openRow}
      />
    )
  }

  // Flat and keyed, so a row that moves between the window and the kept slot is the same element.
  const nodes: ReactNode[] = []
  const gutters: ReactNode[] = []
  let cursor = 0
  segments.forEach(([from, to], at) => {
    nodes.push(<div key={`gap${String(at)}`} aria-hidden style={spacer(from - cursor)} />)
    for (let index = from; index < to; index++) {
      const entry = entries[index]
      nodes.push(renderEntry(entry, index))
      if (ops && entry.kind === "row") {
        gutters.push(
          <RowGutter
            key={entry.key}
            rowId={entry.row.noteId}
            groupKey={entry.groupKey}
            top={index * ROW_HEIGHT}
            height={ROW_HEIGHT}
            active={gutterOn === entry.row.noteId}
            selected={selection.has(entry.row.noteId)}
            inRange={inRange(index)}
            anySelected={selection.size > 0}
            narrow={narrow}
            menuOpen={menuRow?.rowId === entry.row.noteId && menuRow.groupKey === entry.groupKey}
            ops={ops}
            onHover={onHover}
            onLeave={leaveHover}
            onSelect={selectRow}
            onMenu={onGutterMenu}
            onMenuClosed={onMenuClosed}
            onDragStart={begin}
          />,
        )
      }
    }
    cursor = to
  })
  nodes.push(<div key="tail" aria-hidden style={spacer(entries.length - cursor)} />)

  const allState = headerState(selection, allRowIds)

  return (
    <div
      ref={gridRef}
      role="grid"
      tabIndex={0}
      aria-label={label}
      aria-rowcount={entries.length + 1}
      aria-activedescendant={activeDescendant}
      data-database-table
      data-grid-id={gridId}
      onKeyDown={onKeyDown}
      onCopy={(event) => onCopy(event, false)}
      onCut={(event) => onCopy(event, true)}
      onPaste={onPaste}
      onFocus={onFocus}
      onBlur={onBlur}
      onPointerMove={onPointerMove}
      onPointerLeave={clearHover}
      style={{ ...widthVars, ...reachStyle(reach, wide) }}
      className="group/grid relative outline-none"
    >
      <div className="sticky top-0 z-10 bg-canvas">
        <div ref={headRef} role="rowgroup" onScroll={onHeadScroll} className="overflow-hidden">
          <HeaderStrip columns={columns} widths={widths} total={total} fill={fill} labelled={empty} editing={headerEditing} onLiveWidths={setLiveWidths} tinted={tinted} onSelectColumn={selectColumn} />
        </div>
        {floats && scrolledPast ? <div style={{ height: HEADER_HEIGHT, right: wide ? Math.max(0, gridWidth + reach - total - tail) : 0 }} className="absolute top-0 flex items-stretch border-b border-l border-line-grid bg-canvas">{floatingBar}</div> : null}
        {canEdit && allRowIds.length > 0 ? (
          <div
            role="presentation"
            style={{ width: GUTTER_WIDTH, height: HEADER_HEIGHT }}
            className="absolute top-0 right-full flex items-center justify-end pr-1"
          >
            <span
              className={cn(
                "grid size-6 place-items-center transition-opacity duration-[var(--duration-fast)] focus-within:opacity-100 group-hover/grid:opacity-100",
                selection.size > 0 ? "opacity-100" : "opacity-0",
              )}
            >
              <Checkbox checked={allState} label={t("NotesEditor", "DatabaseRowsSelectAll")} onToggle={() => onSelectionChange(toggleAll(selection, allRowIds))} />
            </span>
          </div>
        ) : null}
      </div>
      <div className="relative">
        {ops ? (
          <div role="presentation" style={{ width: GUTTER_WIDTH, height: entries.length * ROW_HEIGHT }} className="absolute top-0 right-full">
            {gutters}
          </div>
        ) : null}
        <ContextMenu>
          {/* When nothing matches, the scrollbar would lie between the column names and the text that says so. */}
          <div
            ref={setSideways}
            className={cn("overflow-x-auto", noMatches ? "[scrollbar-width:none]" : "db-scroll")}
            onScroll={onSideways}
          >
            <ContextMenuTrigger asChild disabled={ops === null}>
              <RowMenuBody ref={bodyRef} role="rowgroup" data-database-body style={{ width: total + tail }} className="relative" onRow={setMenuTarget}>
                {nodes}
                {rects.map((rect) => (
                  <div
                    key={`${String(rect.top)}`}
                    aria-hidden
                    data-range-rect
                    style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
                    className="pointer-events-none absolute z-[5] border border-accent bg-accent/10"
                  />
                ))}
                {drag?.place ? (
                  <div
                    aria-hidden
                    data-drop-line={drag.place.groupKey}
                    style={{ top: drag.place.slot * ROW_HEIGHT - 1, width: total + tail }}
                    className="pointer-events-none absolute left-0 z-10 h-0.5 bg-accent"
                  />
                ) : null}
              </RowMenuBody>
            </ContextMenuTrigger>
          </div>
          {ops && menuTarget !== null && entryIndexOf.has(menuTarget) ? (
            <ContextMenuContent>
              <RowMenuItems rowId={menuTarget} ops={ops} variant="context" />
            </ContextMenuContent>
          ) : null}
        </ContextMenu>
      </div>
      {editorRow && editorProperty && activeRowId && activeColumnId && activeGroupKey !== undefined ? (
        <CellEditor
          key={`${activeRowId}:${activeColumnId}`}
          gridId={gridId}
          cellDomId={cellId(gridId, activeGroupKey, activeRowId, activeColumnId)}
          row={editorRow}
          property={editorProperty}
          locale={locale}
          seed={seed}
          commit={editorCommit}
          onClose={closeEditor}
        />
      ) : null}
    </div>
  )
}

/** The offset in the title text under a point, so a click puts the caret where it landed. Null off the text. */
function caretFromPoint(cell: HTMLElement, x: number, y: number): number | null {
  const text = cell.querySelector("[data-title-text]")
  const range = document.caretRangeFromPoint?.(x, y)
  if (!text || !range || !text.contains(range.startContainer)) return null
  return range.startOffset
}
