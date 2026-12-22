/**
 * The editor of one value of one row, opened from a card's or a list row's menu. It writes through the
 * same cell writes as a table cell, so it records the same quiet entry and raises no toast.
 */

import { useContext, useRef } from "react"

import type { DatabaseRow } from "../api"
import type { Property } from "../model/schema"
import { CellEditingContext, type EditorClose, type EditorCommit } from "../table/cell-editing"
import { CellEditor } from "../table/CellEditor"
import type { ItemView } from "./use-item-view"

function RowPropertyEditor({
  gridId,
  anchorId,
  row,
  property,
  locale,
  onClose,
}: {
  /** The view's grid, so a press or focus in it is not one outside. */
  gridId: string
  /** The DOM id of the card or row the editor opens under. */
  anchorId: string
  row: DatabaseRow
  property: Property
  locale: string
  onClose: (how: EditorClose) => void
}) {
  const commit = useRef<EditorCommit>({ current: null }).current
  const done = useRef(false)
  const close = (how: EditorClose) => {
    // A press outside can be followed by the focus leaving too.
    if (done.current) return
    done.current = true
    // Escape keeps what was typed, as it does in a table cell.
    commit.current?.()
    onClose(how)
  }
  return <CellEditor gridId={gridId} cellDomId={anchorId} beside row={row} property={property} locale={locale} seed={null} commit={commit} onClose={close} />
}

/** The editor of the value a board or a list has open, if any. */
export function ItemPropertyEditor({
  items,
  gridId,
  anchorId,
  rowOf,
  properties,
  locale,
}: {
  items: ItemView
  gridId: string
  anchorId: (gridId: string, item: string) => string
  rowOf: ReadonlyMap<string, DatabaseRow>
  properties: readonly Property[]
  locale: string
}) {
  const cellEditing = useContext(CellEditingContext)
  const { editing } = items
  const row = editing ? rowOf.get(editing.rowId) : undefined
  const property = editing ? properties.find((each) => each.id === editing.propertyId) : undefined
  if (!cellEditing || !editing || !row || !property) return null
  return (
    <RowPropertyEditor
      key={`${editing.rowId}:${editing.propertyId}`}
      gridId={gridId}
      anchorId={anchorId(gridId, editing.item)}
      row={row}
      property={property}
      locale={locale}
      onClose={(how) => items.finishEdit(how !== "outside-grid" && how !== "outside-cell")}
    />
  )
}
