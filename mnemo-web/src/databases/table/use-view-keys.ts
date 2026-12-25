/** Undo, duplicate and delete keys of a whole view. */

import type { RefObject } from "react"

import type { DatabaseHistory } from "../use-history"
import { useHistoryClaim } from "./history-claim"
import { isPrimary, isTextTarget, runHistoryKey, type HistoryKeyEvent } from "./history-keys"
import type { RowActions } from "./use-row-actions"

export function useViewKeys({
  viewRef,
  history,
  editable,
  rowActions,
  rowSelection,
  openTicked,
  duplicateTicked,
  trashRows,
}: {
  viewRef: RefObject<HTMLElement | null>
  history: DatabaseHistory
  editable: boolean
  rowActions: RowActions | null
  rowSelection: ReadonlySet<string>
  /** Selected rows outside collapsed groups. */
  openTicked: readonly string[]
  duplicateTicked: () => void
  trashRows: (ids: readonly string[]) => void
}) {
  // Ctrl+D duplicates the selected rows even if the focus is elsewhere in the view.
  const onDuplicateKey = (event: HistoryKeyEvent) => {
    if (!isPrimary(event) || event.shiftKey || event.altKey || event.defaultPrevented || event.key.toLowerCase() !== "d") return
    if (!editable || !rowActions || openTicked.length === 0 || isTextTarget(event.target)) return
    event.preventDefault()
    event.stopPropagation()
    duplicateTicked()
  }
  // Keys from an open menu also bubble here. Only delete for keys from the rows, the selection bar or the body.
  const onTrashKey = (event: HistoryKeyEvent) => {
    if ((event.key !== "Delete" && event.key !== "Backspace") || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (event.defaultPrevented || !editable || !rowActions || rowSelection.size === 0 || isTextTarget(event.target)) return
    const target = event.target instanceof Element ? event.target : null
    const onRows = target?.closest('[role="tabpanel"], [data-selection-bar]')
    if (target !== document.body && !(onRows && viewRef.current?.contains(onRows))) return
    event.preventDefault()
    event.stopPropagation()
    trashRows([...rowSelection])
  }
  const onViewKey = (event: HistoryKeyEvent) => {
    onDuplicateKey(event)
    onTrashKey(event)
    runHistoryKey(event, history, editable)
  }
  const { claim, held } = useHistoryClaim(onViewKey)

  return { onViewKey, claim, held }
}
