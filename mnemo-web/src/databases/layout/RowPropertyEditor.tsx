/**
 * The editor of one value of one row, opened from a card's or a list row's menu. It writes through the
 * same cell writes as a table cell, so it records the same quiet entry and raises no toast.
 */

import { useRef } from "react"

import type { DatabaseRow } from "../api"
import type { Property } from "../model/schema"
import type { EditorClose, EditorCommit } from "../table/cell-editing"
import { CellEditor } from "../table/CellEditor"

export function RowPropertyEditor({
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
