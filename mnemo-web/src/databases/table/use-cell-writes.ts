/** Cell writes made from a table. Each one is recorded in the database's history, which Ctrl+Z and the clear toast read. */

import { useCallback, useMemo, useRef } from "react"

import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

import { type DatabaseRow, useSetDatabaseCells, type WritableCell } from "../api"
import { normalizeCell } from "../batch"
import { attachToast, beginEntry, undo } from "../history"
import { type CellValue, stringifyCell } from "../model/cell"

export interface CellWrites {
  /** Writes a cell, or clears it when `next` is null. Nothing is sent when the stored cell already holds it. */
  write: (rowId: string, propertyId: string, next: WritableCell | null) => void
  /** Clears a cell and raises a toast with Undo. False when there was nothing to clear. */
  clear: (rowId: string, propertyId: string) => boolean
  /** Ticks or unticks a checkbox cell. */
  toggle: (rowId: string, propertyId: string) => void
}

const same = (stored: CellValue | undefined, next: WritableCell | null) =>
  stored === undefined || next === null ? stored === undefined && next === null : stringifyCell(stored) === stringifyCell(next)

function isWritable(cell: CellValue): cell is WritableCell {
  return cell.kind !== "raw" && cell.kind !== "ref"
}

export function useCellWrites(databaseId: string, rows: readonly DatabaseRow[] | undefined): CellWrites {
  const t = useT()
  const setCells = useSetDatabaseCells().mutateAsync
  const rowsRef = useRef(rows)
  rowsRef.current = rows

  const stored = useCallback(
    (rowId: string, propertyId: string): CellValue | undefined => rowsRef.current?.find((row) => row.noteId === rowId)?.values[propertyId],
    [],
  )

  /** Sends one write and records it. Returns the id of the entry, or null when nothing was sent. */
  const write = useCallback(
    (rowId: string, propertyId: string, next: WritableCell | null): number | null => {
      const before = stored(rowId, propertyId)
      // A value this build cannot read stays as it is: it could not be put back.
      if (before !== undefined && !isWritable(before)) return null
      if (same(before, next)) return null
      const recorder = beginEntry(databaseId, "Cell")
      setCells(next === null ? { databaseId, noteId: rowId, clear: [propertyId] } : { databaseId, noteId: rowId, set: { [propertyId]: next } }).then(
        ({ row, previous }) => {
          try {
            const replaced = previous.find((entry) => entry.propertyId === propertyId)
            if (replaced) {
              const after = normalizeCell(row.values[propertyId] ?? null)
              recorder.add({ kind: "cells", cells: [{ noteId: rowId, propertyId, before: normalizeCell(replaced.value), after }], titles: [] })
            }
          } finally {
            recorder.finish()
          }
        },
        () => recorder.cancel(),
      )
      return recorder.entryId
    },
    [stored, setCells, databaseId],
  )

  const clear = useCallback(
    (rowId: string, propertyId: string): boolean => {
      const before = stored(rowId, propertyId)
      if (before === undefined) return false
      if (!isWritable(before)) return false
      const entryId = write(rowId, propertyId, null)
      if (entryId === null) return false
      const toastId = toast.action(t("NotesEditor", "DatabaseCellCleared"), {
        primary: { label: t("Common", "Undo"), onClick: () => void undo(databaseId, entryId) },
      })
      attachToast(databaseId, entryId, toastId)
      return true
    },
    [stored, write, t, databaseId],
  )

  const toggle = useCallback(
    (rowId: string, propertyId: string) => {
      const before = stored(rowId, propertyId)
      if (before !== undefined && before.kind !== "check") return
      write(rowId, propertyId, { kind: "check", value: before?.value !== true })
    },
    [stored, write],
  )

  const plainWrite = useCallback((rowId: string, propertyId: string, next: WritableCell | null) => void write(rowId, propertyId, next), [write])
  return useMemo(() => ({ write: plainWrite, clear, toggle }), [plainWrite, clear, toggle])
}
