/** A board view: one column per value of the group property, a card per row. */

import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"

import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/ui/icon-button"
import { Menu, MenuContent, MenuItem, MenuSubMenu, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { NoteScrollerContext } from "@/lib/scroller-context"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import { GroupLabel } from "../layout/GroupHeader"
import { groupLabelText } from "../layout/group-name"
import { editableProperties } from "../layout/item-values"
import { useContentReach } from "../reach"
import { useScrollEdges } from "../scroll-edges"
import { RowPropertyEditor } from "../layout/RowPropertyEditor"
import { useItemView } from "../layout/use-item-view"
import type { DatabaseSchema, Property, View } from "../model/schema"
import { CellEditingContext } from "../table/cell-editing"
import { editKindOf } from "../table/cell-keys"
import { NewRowLine } from "../table/NewRowLine"
import type { RowMove } from "../table/row-drag"
import type { RowOps } from "../table/row-menu"
import { findVerticalScroller } from "../table/use-window"
import type { ViewGroupResult } from "../view/engine"
import { BoardCard } from "./BoardCard"
import { boardColumns, boardGroupProperty, COLUMN_PAGE, type BoardColumn } from "./board-layout"
import { useCardDrag, type CardDrop } from "./use-card-drag"

/** The DOM id of a card, which a value editor opens under. */
const cardId = (boardId: string, rowId: string) => `${boardId}-card-${rowId}`

export const COLUMN_WIDTH = 272

export function BoardView({
  schema,
  view,
  groups,
  label,
  properties,
  allProperties,
  locale,
  editable,
  onSetTitle,
  onOpenRow,
  peeked,
  ops,
  selection,
  onSelectionChange,
  onCreateRow,
  onMoveRow,
  onAddStatus,
  onSetColumnHidden,
  pendingEdit,
  onEditStarted,
}: {
  schema: DatabaseSchema
  view: View
  groups: readonly ViewGroupResult[]
  label: string
  /** The properties a card shows under its title, in view order: the title and the group property left out. */
  properties: readonly Property[]
  /** Every live property, for Edit property in a card's menu. */
  allProperties: readonly Property[]
  locale: string
  editable: boolean
  onSetTitle: (noteId: string, title: string) => void
  onOpenRow: (noteId: string) => void
  /** The row open in the side peek, when it was opened from this view. */
  peeked: string | null
  ops: RowOps | null
  selection: ReadonlySet<string>
  onSelectionChange: (next: ReadonlySet<string>) => void
  onCreateRow: (groupKey: string, afterRowId?: string, beforeRowId?: string) => void
  onMoveRow: (move: RowMove) => void
  /** Adds a Status property and groups by it; null when the board cannot be edited. */
  onAddStatus: (() => Promise<void>) | null
  /** Hides or shows a column; null when the board cannot be edited. */
  onSetColumnHidden: ((groupKey: string, hidden: boolean) => void) | null
  pendingEdit: string | null
  onEditStarted: () => void
}) {
  const t = useT()
  const boardId = useId()
  const cellEditing = useContext(CellEditingContext)
  const boardRef = useRef<HTMLDivElement>(null)
  const sideRef = useRef<HTMLDivElement>(null)
  // State as well as a ref, since the scroller mounts late when the board first asks for a group property.
  const [sideEl, setSideEl] = useState<HTMLDivElement | null>(null)
  const setSide = useCallback((el: HTMLDivElement | null) => {
    sideRef.current = el
    setSideEl(el)
  }, [])
  useScrollEdges(sideEl)
  const reachStyle = useContentReach(sideEl)
  const ghostRef = useRef<HTMLDivElement>(null)
  const provided = useContext(NoteScrollerContext)
  const groupProperty = useMemo(() => boardGroupProperty(view, schema), [view, schema])
  const showIcon = view.showIcon !== false
  const canEdit = ops !== null

  const hiddenKeys = useMemo(() => new Set(view.group?.hidden ?? []), [view.group?.hidden])
  const columns = useMemo(() => (groupProperty ? boardColumns(groups, groupProperty, hiddenKeys) : []), [groups, groupProperty, hiddenKeys])
  // The hidden columns a column's menu can bring back, in the engine's order.
  const hiddenColumns = useMemo(
    () => (groupProperty ? boardColumns(groups, groupProperty).filter((column) => hiddenKeys.has(column.key)) : []),
    [groups, groupProperty, hiddenKeys],
  )
  // How many cards each column shows; a column starts with one page of them.
  const [limits, setLimits] = useState<ReadonlyMap<string, number>>(new Map())
  const limitOf = useCallback((key: string) => limits.get(key) ?? COLUMN_PAGE, [limits])
  const shownColumns = useMemo(() => columns.map((column) => column.group.rows.slice(0, limitOf(column.key)).map((row) => row.noteId)), [columns, limitOf])
  const rowOf = useMemo(() => {
    const rows = new Map<string, DatabaseRow>()
    for (const column of columns) for (const row of column.group.rows) rows.set(row.noteId, row)
    return rows
  }, [columns])
  const columnOf = useMemo(() => {
    const keys = new Map<string, BoardColumn>()
    for (const column of columns) for (const row of column.group.rows) if (!keys.has(row.noteId)) keys.set(row.noteId, column)
    return keys
  }, [columns])

  const reveal = useCallback(
    (rowId: string) => {
      const column = columnOf.get(rowId)
      if (!column) return
      const index = column.group.rows.findIndex((row) => row.noteId === rowId)
      // A card past the Load more line brings the pages up to it into the column.
      if (index >= limitOf(column.key)) {
        setLimits((current) => new Map(current).set(column.key, Math.ceil((index + 1) / COLUMN_PAGE) * COLUMN_PAGE))
      }
      requestAnimationFrame(() => document.getElementById(cardId(boardId, rowId))?.scrollIntoView?.({ block: "nearest", inline: "nearest" }))
    },
    [columnOf, limitOf, boardId],
  )

  // A card made past the Load more line shows, so its title can be typed.
  useEffect(() => {
    if (pendingEdit !== null && columnOf.has(pendingEdit) && !shownColumns.some((column) => column.includes(pendingEdit))) reveal(pendingEdit)
  }, [pendingEdit, columnOf, shownColumns, reveal])

  const [menuRow, setMenuRow] = useState<string | null>(null)
  const items = useItemView({
    containerRef: boardRef,
    columns: shownColumns,
    topOf: (rowId) => document.getElementById(cardId(boardId, rowId))?.offsetTop ?? 0,
    editable,
    ops,
    selection,
    onSelectionChange,
    onOpenRow,
    peeked,
    onSetTitle,
    titleOf: (rowId) => rowOf.get(rowId)?.title,
    reveal,
    pendingEdit,
    onEditStarted,
    onMenu: setMenuRow,
  })

  const editingProperties = useMemo(() => editableProperties(cellEditing ? allProperties : []), [allProperties, cellEditing])
  const { startEdit } = items
  const editProperty = useCallback(
    (rowId: string, propertyId: string) => {
      const property = allProperties.find((each) => each.id === propertyId)
      if (!property || !cellEditing) return
      if (editKindOf(property) === "toggle") cellEditing.writes.toggle(rowId, propertyId)
      else startEdit(rowId, propertyId)
    },
    [allProperties, cellEditing, startEdit],
  )
  const takesCards = useCallback((key: string) => columns.some((column) => column.key === key && column.takesCards), [columns])
  const scrollerOf = useCallback(() => provided?.current ?? findVerticalScroller(boardRef.current), [provided])
  const dropCard = useCallback(
    ({ rowId, sourceColumnKey, place }: CardDrop) =>
      onMoveRow({
        rowId,
        sourceGroupKey: sourceColumnKey,
        place: { slot: place.index, groupKey: place.columnKey, ...(place.afterRowId ? { afterRowId: place.afterRowId } : {}), ...(place.beforeRowId ? { beforeRowId: place.beforeRowId } : {}) },
      }),
    [onMoveRow],
  )
  const { drag, begin } = useCardDrag({ boardRef, sideScrollerRef: sideRef, ghostRef, scroller: scrollerOf, takesCards, onDrop: dropCard })

  const [addingStatus, setAddingStatus] = useState(false)
  // Two presses in one task both run before the button is drawn disabled.
  const addingRef = useRef(false)
  const onMenuOpenChange = useCallback((rowId: string, open: boolean) => setMenuRow(open ? rowId : (current) => (current === rowId ? null : current)), [])

  if (!groupProperty) {
    return (
      <div data-board-empty className="flex flex-col items-center gap-2.5 py-8 text-center">
        <p className="text-[14px] text-ink-2">{t("NotesEditor", "DatabaseBoardNeedsGroup")}</p>
        {onAddStatus ? (
          <Button
            variant="outline"
            size="sm"
            disabled={addingStatus}
            onClick={() => {
              if (addingRef.current) return
              addingRef.current = true
              setAddingStatus(true)
              void onAddStatus().finally(() => {
                addingRef.current = false
                setAddingStatus(false)
              })
            }}
          >
            {t("NotesEditor", "DatabaseBoardAddStatus")}
          </Button>
        ) : null}
      </div>
    )
  }

  const showItems = onSetColumnHidden
    ? hiddenColumns.map(({ key, group }) => (
        <MenuItem key={key} onSelect={() => onSetColumnHidden(key, false)}>
          {groupLabelText(group, groupProperty, t)}
        </MenuItem>
      ))
    : []

  if (columns.length === 0 && hiddenColumns.length > 0) {
    return (
      <div data-board-empty className="flex flex-col items-center gap-2.5 py-8 text-center">
        <p className="text-[14px] text-ink-2">{t("NotesEditor", "DatabaseBoardAllHidden")}</p>
        {showItems.length > 0 ? (
          <Menu>
            <MenuTrigger asChild>
              <Button variant="outline" size="sm">
                {t("NotesEditor", "DatabaseBoardShowColumn")}
              </Button>
            </MenuTrigger>
            <MenuContent align="center">{showItems}</MenuContent>
          </Menu>
        ) : null}
      </div>
    )
  }

  const editingRow = items.editing ? rowOf.get(items.editing.rowId) : undefined
  const editingProperty = items.editing ? allProperties.find((property) => property.id === items.editing?.propertyId) : undefined
  const activeMounted = items.active !== null && shownColumns.some((column) => column.includes(items.active ?? ""))

  return (
    <div
      ref={boardRef}
      role="grid"
      tabIndex={0}
      aria-label={label}
      aria-multiselectable={canEdit || undefined}
      aria-activedescendant={activeMounted && items.active !== null ? cardId(boardId, items.active) : undefined}
      data-database-board
      data-grid-id={boardId}
      onKeyDown={items.onKeyDown}
      onFocus={items.onFocus}
      onPointerDown={(event) => {
        // The keys belong to the board after a press anywhere in it, as they do to a table's grid.
        if (event.target instanceof Element && !event.target.closest("input, [role='menu']")) items.focusFromPress()
      }}
      className="relative outline-none"
    >
      <div ref={setSide} style={reachStyle} className="db-scroll overflow-x-auto pb-2">
        <div className="flex w-max items-start gap-2.5">
          {columns.map((column, at) => {
            const rows = column.group.rows
            const shown = shownColumns[at]
            const more = rows.length - shown.length
            const adds = canEdit && column.takesCards
            return (
              <div key={column.key} role="row" aria-label={groupLabelText(column.group, groupProperty, t)} data-column-key={column.key} style={{ width: COLUMN_WIDTH }} className="relative flex shrink-0 flex-col gap-2 rounded-dialog bg-canvas-sunken p-2.5">
                <div data-column-header className="group/column flex h-8 items-center gap-1.5 px-0.5">
                  <GroupLabel group={column.group} property={groupProperty} />
                  <span className="ml-auto flex items-center opacity-0 group-hover/column:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100">
                    {onSetColumnHidden ? (
                      <Menu>
                        <MenuTrigger asChild>
                          <IconButton icon="ellipsis" iconSize={14} label={t("NotesEditor", "DatabaseBoardColumnMenu")} className="p-1" />
                        </MenuTrigger>
                        <MenuContent align="end">
                          <MenuItem icon="eye-off" onSelect={() => onSetColumnHidden(column.key, true)}>
                            {t("NotesEditor", "DatabaseBoardHideColumn")}
                          </MenuItem>
                          {showItems.length > 0 ? (
                            <MenuSubMenu icon="eye" label={t("NotesEditor", "DatabaseBoardShowColumn")}>
                              {showItems}
                            </MenuSubMenu>
                          ) : null}
                        </MenuContent>
                      </Menu>
                    ) : null}
                    {adds ? (
                      <IconButton
                        icon="plus"
                        iconSize={14}
                        label={t("NotesEditor", "DatabaseBoardAddCard")}
                        className="p-1"
                        onClick={() => onCreateRow(column.key, undefined, rows[0]?.noteId)}
                      />
                    ) : null}
                  </span>
                </div>
                {shown.map((id) => {
                  const row = rowOf.get(id)
                  if (!row) return null
                  return (
                    <BoardCard
                      key={id}
                      row={row}
                      domId={cardId(boardId, id)}
                      columnKey={column.key}
                      properties={properties}
                      locale={locale}
                      showIcon={showIcon}
                      active={items.active === id}
                      peeked={peeked === id}
                      selected={selection.has(id)}
                      dragging={drag?.id === id}
                      renaming={items.renaming === id}
                      ops={ops}
                      editProperties={editingProperties}
                      onEditProperty={editProperty}
                      menuOpen={menuRow === id}
                      onMenuOpenChange={onMenuOpenChange}
                      onMenuClosed={items.onMenuClosed}
                      onPress={items.pressItem}
                      onRename={items.startRename}
                      onRenamed={items.finishRename}
                      {...(canEdit ? { onDragStart: begin } : {})}
                    />
                  )
                })}
                {drag?.place?.columnKey === column.key ? (
                  <div aria-hidden data-drop-line={column.key} style={{ top: drag.place.lineTop - 1 }} className="pointer-events-none absolute inset-x-2.5 z-10 h-0.5 rounded-full bg-accent" />
                ) : null}
                {more > 0 ? (
                  <button
                    type="button"
                    data-load-more={column.key}
                    onClick={() => setLimits((current) => new Map(current).set(column.key, shown.length + COLUMN_PAGE))}
                    className={cn("flex h-8 items-center rounded-md px-2 text-left text-[13.5px] text-ink-3 hover:bg-frame-hover")}
                  >
                    {t("NotesEditor", "DatabaseLoadMore")}
                  </button>
                ) : null}
                {adds ? (
                  <div className="h-8 overflow-hidden rounded-md">
                    <NewRowLine bordered={false} onCreate={() => onCreateRow(column.key)} />
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      </div>
      {drag && rowOf.get(drag.id)
        ? createPortal(
            <div
              ref={ghostRef}
              style={{ width: drag.width, transform: `translate(${String(drag.left)}px, ${String(drag.top)}px)` }}
              className="pointer-events-none fixed top-0 left-0 z-50 opacity-90"
            >
              <BoardCard
                row={rowOf.get(drag.id)!}
                domId=""
                columnKey={drag.columnKey}
                properties={properties}
                locale={locale}
                showIcon={showIcon}
                active={false}
                selected={false}
                dragging={false}
                renaming={false}
                ops={null}
                editProperties={editingProperties}
                onEditProperty={editProperty}
                menuOpen={false}
                onMenuOpenChange={onMenuOpenChange}
                onPress={items.pressItem}
                onRename={items.startRename}
                onRenamed={items.finishRename}
                ghost
              />
            </div>,
            document.body,
          )
        : null}
      {cellEditing && editingRow && editingProperty && items.editing ? (
        <RowPropertyEditor
          key={`${items.editing.rowId}:${items.editing.propertyId}`}
          gridId={boardId}
          anchorId={cardId(boardId, items.editing.rowId)}
          row={editingRow}
          property={editingProperty}
          locale={locale}
          onClose={(how) => items.finishEdit(how !== "outside-grid" && how !== "outside-cell")}
        />
      ) : null}
    </div>
  )
}
