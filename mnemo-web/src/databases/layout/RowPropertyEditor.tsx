/** Edits one value from a card or list row menu. It writes like a table cell and shows no toast. */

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
  /** The view's grid. Clicks and focus inside it do not count as outside. */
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
    // An outside click can also be followed by a focus leave. Close only once.
    if (done.current) return
    done.current = true
    // Escape keeps the typed text, as in a table cell.
    commit.current?.()
    onClose(how)
  }
  return <CellEditor gridId={gridId} cellDomId={anchorId} beside row={row} property={property} locale={locale} seed={null} commit={commit} onClose={close} />
}
