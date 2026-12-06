/** Cell writes made from a table, with the undo the grid and the clear toast offer. */

import { useCallback, useEffect, useMemo, useRef } from "react"

import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

import { type DatabaseRow, useSetDatabaseCells, type WritableCell } from "../api"
import { type CellValue, stringifyCell } from "../model/cell"

/** One write: the stored cell before it (undefined when there was none) and what the write left. */
interface Change {
  readonly rowId: string
  readonly propertyId: string
  readonly before: CellValue | undefined
  readonly after: WritableCell | null
}

const MAX_UNDO = 50

export interface CellWrites {
  /** Writes a cell, or clears it when `next` is null. Nothing is sent when the stored cell already holds it. */
  write: (rowId: string, propertyId: string, next: WritableCell | null) => void
  /** Clears a cell and raises a toast with Undo. False when there was nothing to clear. */
  clear: (rowId: string, propertyId: string) => boolean
  /** Ticks or unticks a checkbox cell. */
  toggle: (rowId: string, propertyId: string) => void
  /** Puts back the last write made here, if the cell still holds what it left. False when there was none. */
  undo: () => boolean
  /** Drops the undo history, so Ctrl+Z reaches a newer action such as a row delete. */
  forget: () => void
}

const same = (stored: CellValue | undefined, next: WritableCell | null) =>
  stored === undefined || next === null ? stored === undefined && next === null : stringifyCell(stored) === stringifyCell(next)

function isWritable(cell: CellValue): cell is WritableCell {
  return cell.kind !== "raw" && cell.kind !== "ref"
}

export function useCellWrites(databaseId: string, rows: readonly DatabaseRow[] | undefined): CellWrites {
  const t = useT()
  const setCells = useSetDatabaseCells().mutate
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const history = useRef<Change[]>([])

  // Trashing a row ends what Undo can reach here: the row's own undo is the trash toast.
  useEffect(() => {
    if (!rows || history.current.length === 0) return
    const live = new Set(rows.map((row) => row.noteId))
    if (history.current.some((change) => !live.has(change.rowId))) history.current = []
  }, [rows])

  const stored = useCallback(
    (rowId: string, propertyId: string): CellValue | undefined => rowsRef.current?.find((row) => row.noteId === rowId)?.values[propertyId],
    [],
  )

  const send = useCallback(
    (rowId: string, propertyId: string, next: WritableCell | null) =>
      setCells(next === null ? { databaseId, noteId: rowId, clear: [propertyId] } : { databaseId, noteId: rowId, set: { [propertyId]: next } }),
    [setCells, databaseId],
  )

  const write = useCallback(
    (rowId: string, propertyId: string, next: WritableCell | null) => {
      const before = stored(rowId, propertyId)
      // A value this build cannot read stays as it is: it could not be put back.
      if (before !== undefined && !isWritable(before)) return
      if (same(before, next)) return
      history.current = [...history.current.slice(1 - MAX_UNDO), { rowId, propertyId, before, after: next }]
      send(rowId, propertyId, next)
    },
    [stored, send],
  )

  const revert = useCallback(
    (change: Change): boolean => {
      // A row trashed since has nothing to put back into, and a later write, here or from another window, wins over the undo.
      if (!rowsRef.current?.some((row) => row.noteId === change.rowId)) return false
      if (!same(stored(change.rowId, change.propertyId), change.after)) return false
      if (change.before !== undefined && !isWritable(change.before)) return false
      send(change.rowId, change.propertyId, change.before ?? null)
      return true
    },
    [stored, send],
  )

  const undo = useCallback((): boolean => {
    const change = history.current.at(-1)
    if (!change) return false
    history.current = history.current.slice(0, -1)
    return revert(change)
  }, [revert])

  const clear = useCallback(
    (rowId: string, propertyId: string): boolean => {
      const before = stored(rowId, propertyId)
      if (before === undefined) return false
      if (!isWritable(before)) return false
      write(rowId, propertyId, null)
      const change = history.current.at(-1)
      toast.action(t("NotesEditor", "DatabaseCellCleared"), {
        primary: {
          label: t("Common", "Undo"),
          onClick: () => {
            if (change && history.current.at(-1) === change) history.current = history.current.slice(0, -1)
            if (change) revert(change)
          },
        },
      })
      return true
    },
    [stored, write, revert, t],
  )

  const toggle = useCallback(
    (rowId: string, propertyId: string) => {
      const before = stored(rowId, propertyId)
      if (before !== undefined && before.kind !== "check") return
      write(rowId, propertyId, { kind: "check", value: before?.value !== true })
    },
    [stored, write],
  )

  const forget = useCallback(() => {
    history.current = []
  }, [])

  return useMemo(() => ({ write, clear, toggle, undo, forget }), [write, clear, toggle, undo, forget])
}
