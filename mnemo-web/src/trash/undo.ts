import { useCallback } from "react"

import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

import { restoreBatch, useTrashInvalidator } from "./api"
import { retentionDays } from "./retention"
import type { TrashActionDto } from "./types"

// Deletes need no confirmation since Undo covers a mistake.
export function useUndoDelete() {
  const t = useT()
  const invalidate = useTrashInvalidator()

  return useCallback(
    (deleted: TrashActionDto | readonly TrashActionDto[], onUndo?: () => void): string | undefined => {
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
          } catch {
            failed++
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
          ? t("Trash", "DeletedOneFormat", { 0: first.title })
          : t("Trash", "DeletedManyFormat", { 0: entries.length }),
        {
          description: tPlural(t, "Trash", "KeptForDays", days),
          // Longer than the default so a mistake can be noticed.
          durationMs: 9000,
          primary: { label: t("Trash", "Undo"), onClick: () => (onUndo ? onUndo() : void undo()) },
        },
      )
    },
    [t, invalidate],
  )
}
