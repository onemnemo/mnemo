/** A list view: one line per row, the title on the left and the shown properties on the right, in groups when grouped. */

import { memo, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type SyntheticEvent } from "react"

import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu"
import { IconButton } from "@/components/ui/icon-button"
import { useT } from "@/i18n/useT"
import { NoteScrollerContext } from "@/lib/scroller-context"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import { GroupHeader } from "../layout/GroupHeader"
import { hasValue, isPlainValue } from "../layout/item-values"
import { ItemMenuItems } from "../layout/ItemMenu"
import { ItemTitleEditor } from "../layout/ItemTitleEditor"
import { PropertyValue } from "../layout/PropertyValue"
import { ItemPropertyEditor } from "../layout/RowPropertyEditor"
import { useItemView } from "../layout/use-item-view"
import type { DatabaseSchema, Property, View } from "../model/schema"
import { propertyLabel } from "../table/column-edits"
import { CellView } from "../table/CellView"
import { scrollToReveal } from "../table/grid-keys"
import { NewRowLine } from "../table/NewRowLine"
import { GUTTER_WIDTH, RowGutter } from "../table/RowGutter"
import { groupAcceptsDrops, type DragItem, type RowMove } from "../table/row-drag"
import type { RowOps } from "../table/row-menu"
import { extendRange, toggleId } from "../table/row-select"
import { useRowDrag } from "../table/use-row-drag"
import { RowMenuBody } from "../table/row-menu-body"
import { useRowHover } from "../table/use-row-hover"
import { findVerticalScroller, ROW_HEIGHT, useWindowedRows } from "../table/use-window"
import { groupPropertyOf, type ViewGroupResult } from "../view/engine"
import { fittingSlots, listSlots, sameSlots, type ListSlot } from "./list-slots"

type Entry =
  | { readonly kind: "group"; readonly key: string; readonly group: ViewGroupResult; readonly collapsed: boolean }
  | { readonly kind: "row"; readonly key: string; readonly row: DatabaseRow; readonly groupKey: string }
  | { readonly kind: "new"; readonly key: string; readonly groupKey: string }
  | { readonly kind: "gap"; readonly key: string }

function entriesOf(groups: readonly ViewGroupResult[], collapsed: ReadonlySet<string>, newLine: boolean): Entry[] {
  const entries: Entry[] = []
  for (const group of groups) {
    const grouped = group.key !== "all"
    const isCollapsed = grouped && collapsed.has(group.key)
    if (grouped) entries.push({ kind: "group", key: `g:${group.key}`, group, collapsed: isCollapsed })
    if (isCollapsed) {
      if (newLine) entries.push({ kind: "gap", key: `s:${group.key}` })
      continue
    }
    for (const row of group.rows) entries.push({ kind: "row", key: `${group.key}:${row.noteId}`, row, groupKey: group.key })
    if (newLine) entries.push({ kind: "new", key: `n:${group.key}`, groupKey: group.key })
  }
  return entries
}

/** The key of a row in one group. A list grouped by a multi-select shows a row once for each option it holds. */
const itemKey = (groupKey: string, rowId: string) => `${rowId}\n${groupKey}`
const rowIdOf = (item: string) => item.slice(0, item.indexOf("\n"))

/** The DOM id of a list row, which a value editor opens under. An id takes no spaces, and a text group's key can have some. */
const itemId = (listId: string, item: string) => `${listId}-item-${item.replace(/\s+/g, "_")}`

interface ListRowProps {
  item: string
  row: DatabaseRow
  domId: string
  slots: readonly ListSlot[]
  locale: string
  showIcon: boolean
  active: boolean
  peeked: boolean
  selected: boolean
  hovered: boolean
  dragging: boolean
  renaming: boolean
  onPress: (item: string, event: React.MouseEvent) => void
  onOpen: (rowId: string) => void
  onHover: (rowId: string) => void
  onLeave: (rowId: string) => void
  onRenamed: (title: string, refocus: boolean) => void
}

const ListRow = memo(function ListRow({
  item,
  row,
  domId,
  slots,
  locale,
  showIcon,
  active,
  peeked,
  selected,
  hovered,
  dragging,
  renaming,
  onPress,
  onOpen,
  onHover,
  onLeave,
  onRenamed,
}: ListRowProps) {
  const t = useT()
  return (
    <div
      id={domId}
      role="row"
      data-row-id={row.noteId}
      data-item={item}
      aria-selected={selected || undefined}
      data-active={active ? "" : undefined}
      data-peeked={peeked ? "" : undefined}
      style={{ height: ROW_HEIGHT }}
      onPointerEnter={() => onHover(row.noteId)}
      onPointerLeave={() => onLeave(row.noteId)}
      onClick={(event) => {
        if (event.button !== 0 || (event.target instanceof Element && event.target.closest("button"))) return
        onPress(item, event)
      }}
      className={cn(
        "group/row flex cursor-pointer items-center gap-4 rounded-md px-2 text-[15px] select-none",
        selected ? "bg-accent-wash" : peeked ? "bg-frame-active" : hovered ? "bg-frame-hover" : "hover:bg-frame-hover",
        active && "outline-2 -outline-offset-2 outline-accent",
        dragging && "opacity-50",
      )}
    >
      <div role="gridcell" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        {renaming ? (
          <ItemTitleEditor initial={row.title} onFinish={onRenamed} />
        ) : (
          <>
            <span className="flex min-w-0 items-center gap-1.5 font-medium">
              <CellView row={row} property={TITLE} locale={locale} showIcon={showIcon} />
            </span>
            <IconButton
              icon="maximize-2"
              iconSize={14}
              label={t("NotesEditor", "DatabaseRowOpen")}
              tabIndex={-1}
              onClick={() => onOpen(row.noteId)}
              className={cn("shrink-0 p-1 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100", hovered && "opacity-100")}
            />
          </>
        )}
      </div>
      {slots.map(({ property, width }) => (
        <div
          key={property.id}
          role="gridcell"
          data-property-id={property.id}
          data-tooltip={hasValue(row, property) ? propertyLabel(property, t) : undefined}
          style={{ width }}
          className={cn("flex min-w-0 shrink-0 items-center text-[13.5px]", property.type === "number" && "justify-end")}
        >
          {hasValue(row, property) ? <PropertyValue row={row} property={property} locale={locale} wrap={false} muted={isPlainValue(property)} /> : null}
        </div>
      ))}
    </div>
  )
})

const TITLE: Property = { id: "title", type: "title" }

export function ListView({
  schema,
  view,
  groups,
  label,
  properties,
  allProperties,
  collapsed,
  onToggleGroup,
  onSetAllGroups,
  locale,
  editable,
  onSetTitle,
  onOpenRow,
  peeked,
  ops,
  selection,
  onSelectionChange,
  onMoveRow,
  onCreateRow,
  pendingEdit,
  onEditStarted,
}: {
  schema: DatabaseSchema
  view: View
  groups: readonly ViewGroupResult[]
  label: string
  /** The properties a row shows on its right, as far as they fit, in view order. The title is left out. */
  properties: readonly Property[]
  /** Every live property, for Edit property in a row's menu. */
  allProperties: readonly Property[]
  collapsed: ReadonlySet<string>
  onToggleGroup: (groupKey: string) => void
  onSetAllGroups: (collapse: boolean) => void
  locale: string
  editable: boolean
  onSetTitle: (noteId: string, title: string) => void
  onOpenRow: (noteId: string) => void
  /** The row open in the side peek, when it was opened from this view. */
  peeked: string | null
  ops: RowOps | null
  selection: ReadonlySet<string>
  onSelectionChange: (next: ReadonlySet<string>) => void
  onMoveRow: (move: RowMove) => void
  onCreateRow: (groupKey: string) => void
  pendingEdit: string | null
  onEditStarted: () => void
}) {
  const listId = useId()
  const provided = useContext(NoteScrollerContext)
  const listRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const canEdit = ops !== null
  const groupProperty = useMemo(() => groupPropertyOf(view, schema), [view, schema])
  const showIcon = view.showIcon !== false

  const entries = useMemo(() => entriesOf(groups, collapsed, canEdit), [groups, collapsed, canEdit])
  const { start, end } = useWindowedRows(entries.length, bodyRef)
  const entryIndexOf = useMemo(() => {
    const indexes = new Map<string, number>()
    entries.forEach((entry, index) => {
      if (entry.kind === "row") indexes.set(itemKey(entry.groupKey, entry.row.noteId), index)
    })
    return indexes
  }, [entries])
  const rowOf = useMemo(() => {
    const rows = new Map<string, DatabaseRow>()
    for (const entry of entries) if (entry.kind === "row") rows.set(entry.row.noteId, entry.row)
    return rows
  }, [entries])
  const columns = useMemo(() => [[...entryIndexOf.keys()]], [entryIndexOf])
  const order = useMemo(() => [...rowOf.keys()], [rowOf])
  const scrollerOf = useCallback(() => provided?.current ?? findVerticalScroller(bodyRef.current), [provided])

  const reveal = useCallback(
    (item: string) => {
      const index = entryIndexOf.get(item)
      const body = bodyRef.current
      const scroller = scrollerOf()
      if (index === undefined || !body || !scroller) return
      const bodyTop = body.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
      const next = scrollToReveal(bodyTop + index * ROW_HEIGHT, ROW_HEIGHT, scroller.scrollTop, scroller.clientHeight, ROW_HEIGHT)
      if (next !== scroller.scrollTop) scroller.scrollTop = next
    },
    [entryIndexOf, scrollerOf],
  )

  const [menuItem, setMenuItem] = useState<string | null>(null)
  const items = useItemView({
    containerRef: listRef,
    columns,
    rowIdOf,
    topOf: (item) => (entryIndexOf.get(item) ?? 0) * ROW_HEIGHT,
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
    allProperties,
    onMenu: setMenuItem,
  })

  const { editingProperties, editProperty } = items

  const { hover, onEnter: onHover, onLeave: leaveHover, onMove: onPointerMove, clear: clearHover } = useRowHover(scrollerOf)
  const [menuTarget, setMenuTarget] = useState<string | null>(null)
  // The rows' one menu trigger names only the row, and a row can show in several groups.
  const pressed = useRef<string | null>(null)
  const notePressed = (event: SyntheticEvent) => {
    pressed.current = event.target instanceof Element ? (event.target.closest("[data-item]")?.getAttribute("data-item") ?? null) : null
  }
  const [narrow, setNarrow] = useState(false)
  const [width, setWidth] = useState<number | null>(null)
  const anchor = useRef<string | null>(null)

  useLayoutEffect(() => {
    const measure = () => {
      const box = listRef.current?.getBoundingClientRect()
      if (!box || box.width === 0) return
      setNarrow(box.left - (scrollerOf()?.getBoundingClientRect().left ?? 0) < GUTTER_WIDTH)
      setWidth(box.width)
    }
    measure()
    window.addEventListener("resize", measure)
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure)
    if (listRef.current) observer?.observe(listRef.current)
    return () => {
      window.removeEventListener("resize", measure)
      observer?.disconnect()
    }
  }, [scrollerOf])

  const thisYear = new Date().getFullYear()
  const wanted = useMemo(() => listSlots(properties, groups.flatMap((group) => group.rows), locale, thisYear), [properties, groups, locale, thisYear])
  // Kept while nothing in it differs, so an edit of one row or a resize renders no other row.
  const [allSlots, setAllSlots] = useState(wanted)
  if (wanted !== allSlots && !sameSlots(wanted, allSlots)) setAllSlots(wanted)
  const fitting = width === null ? allSlots.length : fittingSlots(allSlots, width)
  const slots = useMemo(() => allSlots.slice(0, fitting), [allSlots, fitting])

  const dragItems = useMemo<DragItem[]>(
    () =>
      entries.map((entry): DragItem =>
        entry.kind === "group" ? { kind: "group", key: entry.group.key } : entry.kind === "row" ? { kind: "row", id: entry.row.noteId, groupKey: entry.groupKey } : { kind: "edge" },
      ),
    [entries],
  )
  const dropOptions = useMemo(() => ({ collapsed, crossGroups: groupAcceptsDrops(groupProperty) }), [collapsed, groupProperty])
  const openMenu = useCallback(
    (rowId: string, groupKey: string) => {
      if (!selection.has(rowId)) {
        anchor.current = rowId
        onSelectionChange(new Set([rowId]))
      }
      setMenuItem(itemKey(groupKey, rowId))
    },
    [selection, onSelectionChange],
  )
  const { drag, begin } = useRowDrag({ bodyRef, items: dragItems, options: dropOptions, scroller: scrollerOf, onDrop: onMoveRow, onClick: openMenu })

  const selectRow = useCallback(
    (rowId: string, shift: boolean) => {
      onSelectionChange(shift ? extendRange(selection, order, anchor.current, rowId) : toggleId(selection, rowId))
      anchor.current = rowId
    },
    [selection, order, onSelectionChange],
  )

  const onGutterMenu = useCallback((rowId: string | null, groupKey: string) => (rowId === null ? setMenuItem(null) : openMenu(rowId, groupKey)), [openMenu])

  const menuOf = (item: string, variant: "menu" | "context") =>
    ops ? (
      <ItemMenuItems
        rowId={rowIdOf(item)}
        ops={ops}
        properties={editingProperties}
        onRename={() => items.startRename(item)}
        onEditProperty={(_, propertyId) => editProperty(item, propertyId)}
        variant={variant}
      />
    ) : null

  const gutterOn = drag?.id ?? (menuItem === null ? hover : rowIdOf(menuItem))
  // Rows with a title being typed or a value being edited stay mounted wherever the window is.
  const keep = [items.renaming, items.editing?.item].flatMap((item) => {
    const index = item ? entryIndexOf.get(item) : undefined
    return index !== undefined && (index < start || index >= end) ? [index] : []
  })
  const mounted = [...new Set([...keep.filter((index) => index < start), ...Array.from({ length: end - start }, (_, at) => start + at), ...keep.filter((index) => index >= end)])]

  const nodes: ReactNode[] = []
  const gutters: ReactNode[] = []
  let cursor = 0
  const spacer = (count: number): CSSProperties => ({ height: count * ROW_HEIGHT })
  for (const index of mounted) {
    if (index > cursor) nodes.push(<div key={`gap${String(index)}`} aria-hidden style={spacer(index - cursor)} />)
    const entry = entries[index]
    if (entry.kind === "group") {
      nodes.push(
        <GroupHeader
          key={entry.key}
          group={entry.group}
          collapsed={entry.collapsed}
          property={groupProperty}
          editable={canEdit}
          onToggle={onToggleGroup}
          onCreate={onCreateRow}
          onSetAll={onSetAllGroups}
          onEnter={clearHover}
        />,
      )
    } else if (entry.kind === "gap") {
      nodes.push(<div key={entry.key} aria-hidden style={{ height: ROW_HEIGHT }} />)
    } else if (entry.kind === "new") {
      nodes.push(
        <div key={entry.key} style={{ height: ROW_HEIGHT }} onPointerEnter={clearHover}>
          <NewRowLine bordered={false} onCreate={() => onCreateRow(entry.groupKey)} />
        </div>,
      )
    } else {
      const id = entry.row.noteId
      const item = itemKey(entry.groupKey, id)
      nodes.push(
        <ListRow
          key={entry.key}
          item={item}
          row={entry.row}
          domId={itemId(listId, item)}
          slots={slots}
          locale={locale}
          showIcon={showIcon}
          active={items.active === item}
          peeked={peeked === id}
          selected={selection.has(id)}
          hovered={gutterOn === id}
          dragging={drag?.id === id}
          renaming={items.renaming === item}
          onPress={items.pressItem}
          onOpen={onOpenRow}
          onHover={onHover}
          onLeave={leaveHover}
          onRenamed={items.finishRename}
        />,
      )
      if (ops) {
        gutters.push(
          <RowGutter
            key={entry.key}
            rowId={id}
            groupKey={entry.groupKey}
            top={index * ROW_HEIGHT}
            height={ROW_HEIGHT}
            active={gutterOn === id}
            selected={selection.has(id)}
            anySelected={selection.size > 0}
            narrow={narrow}
            menuOpen={menuItem === item}
            ops={ops}
            menuItems={menuItem === item ? menuOf(item, "menu") : undefined}
            onHover={onHover}
            onLeave={leaveHover}
            onSelect={selectRow}
            onMenu={onGutterMenu}
            onMenuClosed={items.onMenuClosed}
            onDragStart={begin}
          />,
        )
      }
    }
    cursor = index + 1
  }
  if (entries.length > cursor) nodes.push(<div key="tail" aria-hidden style={spacer(entries.length - cursor)} />)

  return (
    <div
      ref={listRef}
      role="grid"
      tabIndex={0}
      aria-label={label}
      aria-multiselectable={canEdit || undefined}
      aria-activedescendant={items.active !== null && (items.active === items.renaming || mounted.includes(entryIndexOf.get(items.active) ?? -1)) ? itemId(listId, items.active) : undefined}
      data-database-list
      data-grid-id={listId}
      {...items.gridProps}
      onPointerMove={onPointerMove}
      onPointerLeave={clearHover}
      className="relative outline-none"
    >
      {ops ? (
        <div role="presentation" style={{ width: GUTTER_WIDTH, height: entries.length * ROW_HEIGHT }} className="absolute top-0 right-full mr-1">
          {gutters}
        </div>
      ) : null}
      <ContextMenu>
        <ContextMenuTrigger asChild disabled={ops === null}>
          <RowMenuBody
            ref={bodyRef}
            role="rowgroup"
            data-database-body
            className="relative -mx-2"
            onContextMenuCapture={notePressed}
            onPointerDownCapture={notePressed}
            onRow={() => setMenuTarget(pressed.current)}
          >
            {nodes}
            {drag?.place ? (
              <div aria-hidden data-drop-line={drag.place.groupKey} style={{ top: drag.place.slot * ROW_HEIGHT - 1 }} className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-accent" />
            ) : null}
          </RowMenuBody>
        </ContextMenuTrigger>
        {ops && menuTarget !== null && entryIndexOf.has(menuTarget) ? (
          <ContextMenuContent>{menuOf(menuTarget, "context")}</ContextMenuContent>
        ) : null}
      </ContextMenu>
      <ItemPropertyEditor items={items} gridId={listId} anchorId={itemId} rowOf={rowOf} properties={allProperties} locale={locale} />
    </div>
  )
}
