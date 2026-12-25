/** Cell writes from a table. Each one is added to the database's undo history. */

import { type QueryClient, useQueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, useRef } from "react"

import type { DatabaseDto, NoteSummaryDto } from "@/api/types"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { noteListKey } from "@/notes/api"
import { toast } from "@/stores/toast"

import { databaseKey, databaseRowsKey, type DatabaseRow, useApplyDatabaseBatch, useSetDatabaseCells, type WritableCell } from "../api"
import { BatchLimitError, normalizeCell } from "../batch"
import { attachToast, beginEntry, type CellChange, type TitleChange, undo } from "../history"
import { warnPasteTooManyRows } from "../import/store"
import { type CellValue, stringifyCell } from "../model/cell"
import { createdPart } from "../use-row-verbs"
import type { Plan } from "./range-plan"

export type PlanKind = "paste" | "clear" | "cut" | "fill" | "edit"

const TOAST_KEY: Readonly<Record<PlanKind, string>> = { paste: "DatabasePasted", clear: "DatabaseRangeCleared", cut: "DatabaseRangeCut", fill: "DatabaseRangeFilled", edit: "DatabaseBulkEdited" }
const ENTRY_LABEL: Readonly<Record<PlanKind, string>> = { paste: "Paste", clear: "Clear", cut: "Cut", fill: "Fill", edit: "Edit" }

/** The folder of the database's note, from loaded data. A CSV import offered from the table goes in the same folder. */
function hostFolder(client: QueryClient, databaseId: string): string | null {
  const host = client.getQueryData<DatabaseDto>(databaseKey(databaseId))?.hostNoteId
  if (!host) return null
  return client.getQueryData<NoteSummaryDto[]>(noteListKey)?.find((note) => note.id === host)?.folderId ?? null
}

/** A new toast replaces the old one to avoid a stack of toasts. */
const editToast = new Map<string, string>()

function offerEditUndo(databaseId: string, entryId: number, text: string, label: string): void {
  const previous = editToast.get(databaseId)
  if (previous !== undefined) toast.dismiss(previous)
  const toastId = toast.action(text, { primary: { label, onClick: () => void undo(databaseId, entryId) } })
  editToast.set(databaseId, toastId)
  attachToast(databaseId, entryId, toastId)
}

export interface CellWrites {
  /** Null clears the cell. Nothing is sent if the value is unchanged. */
  write: (rowId: string, propertyId: string, next: WritableCell | null) => void
  /** Also shows an Undo toast. False if there was nothing to clear. */
  clear: (rowId: string, propertyId: string) => boolean
  toggle: (rowId: string, propertyId: string) => void
  /** Sends a paste, clear or fill as one batch and one history entry. Returns the new row ids, or null if nothing was written. */
  applyPlan: (plan: Plan, kind: PlanKind) => Promise<{ created: readonly string[] } | null>
}

const same = (stored: CellValue | undefined, next: WritableCell | null) =>
  stored === undefined || next === null ? stored === undefined && next === null : stringifyCell(stored) === stringifyCell(next)

function isWritable(cell: CellValue): cell is WritableCell {
  return cell.kind !== "raw" && cell.kind !== "ref"
}

/** With `viewId`, pasted rows are placed in that view. They go to the end of other views. */
export function useCellWrites(databaseId: string, rows: readonly DatabaseRow[] | undefined, viewId?: string): CellWrites {
  const t = useT()
  const setCells = useSetDatabaseCells().mutateAsync
  const applyBatch = useApplyDatabaseBatch().mutateAsync
  const client = useQueryClient()
  const rowsRef = useRef(rows)
  rowsRef.current = rows

  const stored = useCallback(
    (rowId: string, propertyId: string): CellValue | undefined => rowsRef.current?.find((row) => row.noteId === rowId)?.values[propertyId],
    [],
  )

  /** Returns the history entry id, or null if nothing was sent. */
  const write = useCallback(
    (rowId: string, propertyId: string, next: WritableCell | null): number | null => {
      const before = stored(rowId, propertyId)
      // Leave values this version cannot read because undo could not restore them.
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
      offerEditUndo(databaseId, entryId, t("NotesEditor", "DatabaseCellCleared"), t("Common", "Undo"))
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

  const applyPlan = useCallback(
    async (plan: Plan, kind: PlanKind) => {
      const { counts } = plan
      if (counts.tooManyRows) {
        warnPasteTooManyRows(t, hostFolder(client, databaseId))
        return null
      }
      if (plan.writes.length === 0 && plan.newRows.length === 0) {
        toast.info(t("NotesEditor", counts.readOnly > 0 ? "DatabasePasteReadOnly" : "DatabaseRangeNothing"))
        return null
      }
      const recorder = beginEntry(databaseId, ENTRY_LABEL[kind])
      try {
        const newRows = {
          ...(plan.afterRowId === undefined ? {} : { afterRowId: plan.afterRowId }),
          ...(viewId === undefined ? {} : { viewId }),
          rows: plan.newRows,
        }
        const outcome = await applyBatch({ databaseId, request: { writes: plan.writes, ...(plan.newRows.length > 0 ? { newRows } : {}) } })
        // Writes over 1,000 rows return no rows. The cache has been refetched by now unless that read failed.
        const unread = outcome.refetch && client.getQueryState(databaseRowsKey(databaseId))?.status !== "success"
        const answered = outcome.refetch ? (client.getQueryData<DatabaseRow[]>(databaseRowsKey(databaseId)) ?? []) : outcome.rows
        const after = new Map(answered.map((row) => [row.noteId, row]))
        const cells: CellChange[] = []
        const titles: TitleChange[] = []
        for (const entry of unread ? [] : outcome.previous) {
          const row = after.get(entry.noteId)
          if (!row) continue
          if (entry.propertyId === "title") titles.push({ noteId: entry.noteId, before: entry.title ?? "", after: row.title })
          else cells.push({ noteId: entry.noteId, propertyId: entry.propertyId, before: normalizeCell(entry.value), after: normalizeCell(row.values[entry.propertyId] ?? null) })
        }
        let recorded = false
        if (cells.length > 0 || titles.length > 0) {
          recorder.add({ kind: "cells", cells, titles })
          recorded = true
        }
        const rows = unread ? [] : outcome.created.flatMap((id) => after.get(id) ?? [])
        if (rows.length > 0) {
          recorder.add(createdPart(rows))
          recorded = true
        }
        recorder.finish()
        const parts = [tPlural(t, "NotesEditor", TOAST_KEY[kind], counts.written)]
        if (counts.misfit > 0) parts.push(tPlural(t, "NotesEditor", "DatabasePasteMisfit", counts.misfit))
        if (counts.columnsDropped > 0) parts.push(tPlural(t, "NotesEditor", "DatabasePasteColumnsDropped", counts.columnsDropped))
        if (counts.readOnly > 0) parts.push(t("NotesEditor", "DatabasePasteReadOnly"))
        if (counts.collapsed) parts.push(tPlural(t, "NotesEditor", "DatabaseBulkCollapsed", counts.collapsed))
        if (unread) parts.push(t("NotesEditor", "DatabaseUndoUnavailable"))
        const text = parts.join(". ")
        if (unread) {
          toast.warning(text)
          return { created: outcome.created }
        }
        if (!recorded) {
          toast.info(text)
          return { created: outcome.created }
        }
        offerEditUndo(databaseId, recorder.entryId, text, t("Common", "Undo"))
        return { created: outcome.created }
      } catch (error) {
        recorder.cancel()
        if (error instanceof BatchLimitError && error.limit === "newRows") warnPasteTooManyRows(t, hostFolder(client, databaseId))
        else if (error instanceof BatchLimitError) toast.warning(t("NotesEditor", "DatabaseRangeTooLarge"))
        else if ((error as { status?: number }).status === 400) toast.warning(t("NotesEditor", "DatabasePasteFailed"))
        else toast.warning(t("App", "MutationErrorTitle"))
        return null
      }
    },
    [applyBatch, client, databaseId, t, viewId],
  )

  const plainWrite = useCallback((rowId: string, propertyId: string, next: WritableCell | null) => void write(rowId, propertyId, next), [write])
  return useMemo(() => ({ write: plainWrite, clear, toggle, applyPlan }), [plainWrite, clear, toggle, applyPlan])
}
