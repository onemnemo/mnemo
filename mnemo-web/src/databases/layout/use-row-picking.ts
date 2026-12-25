/** Row selection with the checkboxes and the drag handles of a table or list. */

import { useCallback, useRef, type RefObject } from "react"

import { extendRange, toggleId } from "../table/row-select"

export interface PickedRow {
  readonly rowId: string
  readonly groupKey: string
}

export interface RowPicking {
  /** The row a Shift+click extends from. */
  anchor: RefObject<string | null>
  selectRow: (rowId: string, shift: boolean) => void
  /** Opens the menu of a row. Also selects the row unless it is already selected. */
  openMenu: (rowId: string, groupKey: string) => void
  /** For the row controls. A null row closes the menu. */
  onGutterMenu: (rowId: string | null, groupKey: string) => void
}

export function useRowPicking(options: {
  selection: ReadonlySet<string>
  /** Row ids in display order. */
  order: readonly string[]
  onSelectionChange: (next: ReadonlySet<string>) => void
  onMenu: (row: PickedRow | null) => void
}): RowPicking {
  // Read from a ref so the callbacks stay the same and rows are not drawn again.
  const live = useRef(options)
  live.current = options
  const anchor = useRef<string | null>(null)

  const selectRow = useCallback((rowId: string, shift: boolean) => {
    const { selection, order, onSelectionChange } = live.current
    const next = shift ? extendRange(selection, order, anchor.current, rowId) : toggleId(selection, rowId)
    anchor.current = rowId
    onSelectionChange(next)
  }, [])

  const openMenu = useCallback((rowId: string, groupKey: string) => {
    const { selection, onSelectionChange, onMenu } = live.current
    if (!selection.has(rowId)) {
      anchor.current = rowId
      onSelectionChange(new Set([rowId]))
    }
    onMenu({ rowId, groupKey })
  }, [])

  const onGutterMenu = useCallback(
    (rowId: string | null, groupKey: string) => (rowId === null ? live.current.onMenu(null) : openMenu(rowId, groupKey)),
    [openMenu],
  )

  return { anchor, selectRow, openMenu, onGutterMenu }
}
