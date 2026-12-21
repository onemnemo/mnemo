import { useCallback } from "react"

import { tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"
import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

import { restoreBatch, useTrashInvalidator } from "./api"
import { PartialRestoreError } from "./restore-error"
import { retentionDays } from "./retention"
import { trashTitle } from "./title"
import type { TrashActionDto } from "./types"

type Deleted = TrashActionDto | readonly TrashActionDto[]

/** Takes the place of restoring from Trash. It returns false when it cannot, and the restore runs after all. */
type OwnUndo = () => boolean | void

// Deletes need no confirmation since Undo covers a mistake.
export function useUndoDelete() {
  const t = useT()
  const invalidate = useTrashInvalidator()

  return useCallback((deleted: Deleted, onUndo?: OwnUndo) => offerUndoDelete(t, invalidate, deleted, onUndo), [t, invalidate])
}

/** For callers outside React. */
export function offerUndoDelete(t: TranslateFn, invalidate: () => void, deleted: Deleted, onUndo?: OwnUndo): string | undefined {
  const actions = "batchId" in deleted ? [deleted] : deleted
  const entries = actions.flatMap((action) => action.entries)
  const first = entries[0]
  // Nothing was taken so there is nothing to undo.
  if (!first) return undefined

  invalidate()

  const undo = async () => {
    let pending = 0
    let failed = 0
    for (const action of actions) {
      try {
        pending += (await restoreBatch(action.batchId)).pendingCount
      } catch (error) {
        if (error instanceof PartialRestoreError) pending++
        else failed++
      }
    }
    // A pending entry means the batch changed after the delete.
    if (failed === actions.length) toast.warning(t("Trash", "UndoFailed"))
    else if (pending + failed > 0) toast.warning(t("Trash", "UndoIncomplete"))
    invalidate()
  }

  const days = retentionDays(first)
  return toast.action(
    entries.length === 1
      ? t("Trash", "DeletedOneFormat", { 0: trashTitle(t, first.title) })
      : t("Trash", "DeletedManyFormat", { 0: entries.length }),
    {
      description: tPlural(t, "Trash", "KeptForDays", days),
      // Longer than the default so a mistake can be noticed.
      durationMs: 9000,
      primary: {
        label: t("Trash", "Undo"),
        onClick: () => {
          if (!onUndo || onUndo() === false) void undo()
        },
      },
    },
  )
}
