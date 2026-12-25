import { memo, type MouseEvent } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { DatabaseRow } from "../api"
import type { Property } from "../model/schema"
import { CellView } from "./CellView"
import { columnVar, TAIL_VAR } from "./column-width"
import { cellId, type GridPosition } from "./grid-keys"
import { TitleEditor } from "./TitleEditor"
import { ROW_HEIGHT } from "./use-window"

interface TableRowProps {
  row: DatabaseRow
  groupKey: string
  /** Index in the whole table including the header row. Only rows near the screen are rendered. */
  rowIndex: number
  columns: readonly Property[]
  locale: string
  showIcon: boolean
  /** Adds an empty cell after the last column. The row border then matches the header width. */
  tail: boolean
  gridId: string
  activeColumn: string | null
  editing: boolean
  seed: string | null
  /** Caret position from the click. Null selects the whole title. */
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

export const TableRow = memo(function TableRow({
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
}: TableRowProps) {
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
                  // Covers the end of the title and needs an opaque background.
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
