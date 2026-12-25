/** Copies, cuts and pastes the active cell or range. */

import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type RefObject } from "react"

import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

import type { DatabaseSchema, View } from "../model/schema"
import { newRowCells, newRowClear } from "../view/newRow"
import { CELLS_FORMAT, holdsBlock, parseTsv, readCells, writeClipboard } from "./clipboard"
import { positionAt, rangeBetween, rangeOf, rowIndexOf, type GridLayout, type GridPosition, type GridState } from "./grid-keys"
import { isTextTarget } from "./history-keys"
import type { LiveGrid } from "./live-grid"
import { planClear, planPaste, rangeCopy, type PlanInput } from "./range-plan"

export function useRangeClipboard({
  gridRef,
  live,
  stateRef,
  quiet,
  layout,
  view,
  schema,
  planInput,
  finishEdit,
  setRange,
}: {
  gridRef: RefObject<HTMLElement | null>
  live: RefObject<LiveGrid>
  stateRef: RefObject<GridState>
  quiet: RefObject<GridPosition | null>
  layout: GridLayout
  view: View
  schema: DatabaseSchema
  planInput: () => PlanInput
  finishEdit: (next: GridState) => void
  setRange: (next: GridState) => void
}) {
  const t = useT()
  /** Default values for a row added after the last one. Same as "+ New" in that row's group. */
  const newRowOf = () => {
    const last = live.current.entries.findLast((entry) => entry.kind === "row")
    const groupKey = last?.kind === "row" ? last.groupKey : "all"
    const cells = newRowCells(view, schema, groupKey)
    return { cells, clear: newRowClear(view, schema, groupKey, cells) }
  }

  // A pasted block to select once it is in the table.
  const pasted = useRef<{ rowIds: readonly string[]; groupKey?: string; columnIds: readonly string[]; state: GridState } | null>(null)
  const [pasteCount, setPasteCount] = useState(0)

  /** Null while a field is open or when nothing is active. */
  const clipboardRange = useCallback(() => (stateRef.current.editing ? null : rangeOf(stateRef.current, live.current.layout)), [live, stateRef])

  const onCopy = (event: ClipboardEvent<HTMLDivElement>, cut: boolean) => {
    // Controls and portaled menus inside the grid have their own clipboard. The view handles copy for selected rows.
    if (event.target !== event.currentTarget || live.current.selection.size > 0) return
    const range = clipboardRange()
    if (!range || !event.clipboardData) return
    event.preventDefault()
    writeClipboard(event.clipboardData, rangeCopy(range, planInput()))
    if (cut && live.current.layout.editable && live.current.cellEditing) void live.current.cellEditing.writes.applyPlan(planClear(range, planInput(), live.current.layout.titleColumnId), "cut")
  }

  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const intoTable = stateRef.current.editing && isTextTarget(event.target) && holdsBlock(event.clipboardData)
    if (event.target !== event.currentTarget && !intoTable) return
    if (!live.current.layout.editable || !live.current.cellEditing) return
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
    const { rowIds, groupKeys, columnIds } = live.current.layout
    void live.current.cellEditing.writes.applyPlan(plan, "paste").then((done) => {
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

  // WebKit disables copy and cut without a text selection unless these events are cancelled.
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
  }, [gridRef, clipboardRange])

  useEffect(() => {
    const block = pasted.current
    if (!block) return
    const from = rowIndexOf(layout, { rowId: block.rowIds[0], groupKey: block.groupKey })
    // Select the block only if its rows stayed together. After a sort a rectangle would cover other rows.
    if (from < 0 || !block.rowIds.every((id, index) => layout.rowIds[from + index] === id)) {
      if (block.rowIds.every((id) => layout.rowIds.includes(id))) pasted.current = null
      return
    }
    pasted.current = null
    if (stateRef.current !== block.state) return
    const active = { ...positionAt(layout, from, 0), columnId: block.columnIds[0] }
    quiet.current = active
    setRange(rangeBetween({ ...positionAt(layout, from + block.rowIds.length - 1, 0), columnId: block.columnIds[block.columnIds.length - 1] }, active))
  }, [stateRef, quiet, layout, pasteCount, setRange])

  return { onCopy, onPaste }
}
