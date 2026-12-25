import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"

import { Checkbox } from "@/components/ui/checkbox"
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu"
import { useT } from "@/i18n/useT"
import { NoteScrollerContext } from "@/lib/scroller-context"
import { cn } from "@/lib/utils"

import { reachStyle } from "../reach"
import { useScrollEdges } from "../scroll-edges"
import type { DatabaseSchema, Property, View } from "../model/schema"
import { GroupHeader } from "../layout/GroupHeader"
import type { RowEntry } from "../layout/row-entries"
import { useKeyMenu } from "../layout/use-key-menu"
import { useRowPicking } from "../layout/use-row-picking"
import { groupPropertyOf, type ViewGroupResult } from "../view/engine"
import { CellEditingContext } from "./cell-editing"
import { CellEditor } from "./CellEditor"
import { cellId, collapsed as collapsedRange, IDLE, indexOfActive, isMultiCell, rangeOf, scrollToReveal, type GridState } from "./grid-keys"
import { onGridKeyDown } from "./grid-key-down"
import { FooterRow } from "./FooterRow"
import { HeaderStrip, type HeaderEditing } from "./HeaderStrip"
import type { LiveGrid } from "./live-grid"
import { NewRowLine } from "./NewRowLine"
import { GUTTER_WIDTH, RowGutter } from "./RowGutter"
import { RowMenuItems } from "./RowMenu"
import { groupAcceptsDrops, type RowMove } from "./row-drag"
import type { RowOps } from "./row-menu"
import { headerState, toggleAll } from "./row-select"
import type { PlanInput } from "./range-plan"
import { rangeRects } from "./range-geometry"
import { RowMenuBody } from "./row-menu-body"
import { TableRow } from "./TableRow"
import { useCellClick } from "./use-cell-click"
import { useCellDrag } from "./use-cell-drag"
import { useCellEdit } from "./use-cell-edit"
import { useCellRange } from "./use-cell-range"
import { useColumnWidths } from "./use-column-widths"
import { useGridFocus } from "./use-grid-focus"
import { useGridRows } from "./use-grid-rows"
import { useRangeClipboard } from "./use-range-clipboard"
import { useRowDrag } from "./use-row-drag"
import { useRowHover } from "./use-row-hover"
import { useScrolledPast } from "./use-scrolled-past"
import { useSidewaysSync } from "./use-sideways-sync"
import { useTypedText } from "./use-typed-text"
import { findVerticalScroller, HEADER_HEIGHT, revealRow, ROW_HEIGHT, useWindowedRows } from "./use-window"

const NO_COLUMNS: ReadonlySet<string> = new Set()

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
  /** A filter or search hides every row. */
  noMatches?: boolean
  label: string
  columns: readonly Property[]
  collapsed: ReadonlySet<string>
  onToggleGroup: (groupKey: string) => void
  onSetAllGroups: (collapse: boolean) => void
  locale: string
  editable: boolean
  onSetTitle: (noteId: string, title: string) => void
  onOpenRow: (noteId: string) => void
  /** Null unless the side peek was opened from this view. */
  peeked: string | null
  /** Null if the header cannot be edited. */
  headerEditing: HeaderEditing | null
  /** Null hides the row controls. */
  ops: RowOps | null
  selection: ReadonlySet<string>
  onSelectionChange: (next: ReadonlySet<string>) => void
  onMoveRow: (move: RowMove) => void
  /** Adds a row at the end of the group. */
  onCreateRow: (groupKey: string) => void
  /** A new row. Its title starts editing once it is in the list. */
  pendingEdit: string | null
  /** A new row was requested but has not arrived. The grid takes focus and buffers typing. */
  awaitingRow: boolean
  onEditStarted: () => void
  /** Shown over the column names after the top selection bar scrolls out of view. */
  floatingBar?: ReactNode
}) {
  const t = useT()
  const gridId = useId()
  const cellEditing = useContext(CellEditingContext)
  const gridRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const sidewaysRef = useRef<HTMLDivElement>(null)
  const { follow: followBody, onBodyScroll: onSideways, onHeadScroll } = useSidewaysSync(headRef, sidewaysRef)
  const provided = useContext(NoteScrollerContext)
  const scrollerOf = useCallback(() => provided?.current ?? findVerticalScroller(bodyRef.current), [provided])

  const empty = !noMatches && groups.every((group) => group.rows.length === 0)
  const [sidewaysEl, setSidewaysEl] = useState<HTMLDivElement | null>(null)
  const setSideways = useCallback((el: HTMLDivElement | null) => {
    sidewaysRef.current = el
    setSidewaysEl(el)
  }, [])
  useScrollEdges(sidewaysEl, [headRef])
  const { gridWidth, reach, widths, offsets, total, fill, tail, wide, widthVars, narrow, setLiveWidths } = useColumnWidths({
    gridRef,
    scrollerOf,
    columns,
    view,
    empty,
    canAddColumn: headerEditing !== null,
  })
  const groupProperty = useMemo(() => groupPropertyOf(view, schema), [view, schema])
  const showIcon = view.showIcon !== false
  const canEdit = ops !== null

  // Row order is frozen while a cell editor is open. Otherwise the edited row could move.
  const [frozen, setFrozen] = useState<readonly ViewGroupResult[] | null>(null)
  // Also kept in a ref so two keys in one frame see each other's result.
  const [grid, setGridState] = useState<GridState>(IDLE)
  const stateRef = useRef(grid)
  const setGrid = useCallback((next: GridState) => {
    stateRef.current = next
    setGridState(next)
    // Unfreeze the rows however the edit ended.
    if (!next.editing) setFrozen(null)
  }, [])

  const { entries, layout, rowEntries, entryIndexOf, rowOf, rowsBefore, allRowIds, dragItems } = useGridRows({
    groups,
    frozen,
    cellEditing,
    collapsed,
    columns,
    view,
    editable,
    canEdit,
  })
  const { start, end } = useWindowedRows(entries.length, bodyRef)

  // Typing is buffered until the title field of the new row is open.
  const buffering = awaitingRow || pendingEdit !== null
  const latest: LiveGrid = {
    layout,
    entries,
    rowOf,
    startRow: rowsBefore[start] ?? 0,
    columns,
    offsets,
    groups,
    selection,
    onSelectionChange,
    cellEditing,
    canEdit,
    buffering,
  }
  const live = useRef(latest)
  live.current = latest
  const propertyOf = useCallback((columnId: string) => live.current.columns.find((property) => property.id === columnId), [])

  const [menuRow, setMenuRow] = useState<{ rowId: string; groupKey: string } | null>(null)
  const focusGrid = useCallback(() => gridRef.current?.focus({ preventScroll: true }), [])
  const { opened: menuOpened, onMenuClosed } = useKeyMenu(focusGrid)
  const { anchor, selectRow, openMenu: openRowMenu, onGutterMenu } = useRowPicking({ selection, order: layout.rowIds, onSelectionChange, onMenu: setMenuRow })

  const crossGroups = groupAcceptsDrops(groupProperty)
  const dropOptions = useMemo(() => ({ collapsed, crossGroups }), [collapsed, crossGroups])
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

  const floats = floatingBar != null && floatingBar !== false
  const scrolledPast = useScrolledPast(gridRef, scrollerOf, floats)

  const { seed, caret, editorCommit, finishEdit, loadTitle, saveEdit, onEditStart, closeEditor, onDraft, onEditBlur } = useCellEdit({
    gridRef,
    live,
    stateRef,
    setGrid,
    setFrozen,
    layout,
    propertyOf,
    onSetTitle,
  })
  const { quiet, setRange, selectColumn } = useCellRange({ gridRef, live, stateRef, finishEdit })
  const { swallowClick, onCellDown } = useCellDrag({ bodyRef, headRef, sidewaysRef, live, stateRef, quiet, finishEdit, setRange, scrollerOf, followBody })
  const { follow, onCellClick } = useCellClick({ live, swallowClick, propertyOf, onEditStart })

  const planInput = (): PlanInput => ({
    databaseId,
    checkWords: { yes: t("NotesEditor", "DatabaseCheckYes"), no: t("NotesEditor", "DatabaseCheckNo") },
    rowIds: live.current.layout.rowIds,
    columnIds: live.current.layout.columnIds,
    rowOf: (id) => live.current.rowOf.get(id),
    propertyOf,
    locale,
  })
  const { onCopy, onPaste } = useRangeClipboard({ gridRef, live, stateRef, quiet, layout, view, schema, planInput, finishEdit, setRange })
  const typedWhileWaiting = useTypedText({ gridRef, live, stateRef, buffering, pendingEdit, entryIndexOf, propertyOf, onEditStart, onEditStarted })

  // Selecting rows ends the range.
  useEffect(() => {
    const current = stateRef.current
    if (selection.size > 0 && (current.anchor || current.all)) setGrid(collapsedRange(current))
  }, [selection, setGrid])

  const position = indexOfActive(grid, layout)
  const activeEntry = position ? rowEntries[position.row] : undefined
  const activeRowId = position ? layout.rowIds[position.row] : null
  const activeGroupKey = position ? layout.groupKeys?.[position.row] : undefined
  const activeColumnId = position ? layout.columnIds[position.column] : null
  const editorProperty = grid.editing && grid.active && grid.active.columnId !== layout.titleColumnId ? propertyOf(grid.active.columnId) : undefined
  const editorEntry = editorProperty && activeEntry !== undefined ? entries[activeEntry] : undefined
  const editorRow = editorEntry?.kind === "row" ? editorEntry.row : undefined

  const revealEntry = (entry: number) => revealRow(bodyRef.current, scrollerOf(), entry)
  const { openedFrom, openRow, onFocus, onBlur } = useGridFocus({
    gridRef,
    gridId,
    live,
    stateRef,
    setGrid,
    finishEdit,
    peeked,
    rowEntries,
    entryIndexOf,
    revealEntry,
    onOpenRow,
  })
  const openActiveMenu = () => {
    menuOpened()
    // The menu is attached to the row. The row may be scrolled out of the rendered window.
    const entry = activeEntry === undefined ? undefined : entries[activeEntry]
    if (activeEntry !== undefined) revealEntry(activeEntry)
    if (entry?.kind === "row") setMenuRow({ rowId: entry.row.noteId, groupKey: entry.groupKey })
  }

  useLayoutEffect(() => {
    if (activeEntry === undefined || position === null) return
    if (stateRef.current.active === quiet.current) {
      // Skip once only. Later sorts or new rows above must be followed.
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
    // Only scroll for a new active cell, not for resizes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRowId, activeColumnId, activeEntry])

  // Keep the edited row mounted outside the window so the draft is not lost.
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
  const renderEntry = (entry: RowEntry, index: number) => {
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
      <TableRow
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

  // A flat keyed list keeps the same element when a row moves in or out of the kept slot.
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
      onKeyDown={(event) =>
        onGridKeyDown(event, {
          gridRef,
          live,
          stateRef,
          setGrid,
          finishEdit,
          loadTitle,
          saveEdit,
          onEditStart,
          follow,
          propertyOf,
          planInput,
          anchor,
          openedFrom,
          typedWhileWaiting,
          ops,
          openActiveMenu,
          onOpenRow,
          onSelectionChange,
        })
      }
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
          <HeaderStrip
            columns={columns}
            widths={widths}
            total={total}
            fill={fill}
            labelled={empty}
            editing={headerEditing}
            onLiveWidths={setLiveWidths}
            tinted={tinted}
            onSelectColumn={selectColumn}
          />
        </div>
        {floats && scrolledPast ? (
          <div
            style={{ height: HEADER_HEIGHT, right: wide ? Math.max(0, gridWidth + reach - total - tail) : 0 }}
            className="absolute top-0 flex items-stretch border-b border-l border-line-grid bg-canvas"
          >
            {floatingBar}
          </div>
        ) : null}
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
          {/* With no matches a scrollbar would sit between the column names and the message. */}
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
