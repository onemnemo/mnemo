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
    (action: TrashActionDto) => {
      const [first, ...rest] = action.entries
      // Nothing was taken so there is nothing to undo.
      if (!first) return

      invalidate()

      const undo = async () => {
        try {
          const result = await restoreBatch(action.batchId)
          invalidate()
          // A pending entry means the batch changed after the delete.
          if (result.pendingCount > 0) toast.warning(t("Trash", "UndoIncomplete"))
        } catch {
          toast.warning(t("Trash", "UndoFailed"))
        }
      }

      const days = retentionDays(first)
      toast.action(
        rest.length === 0
          ? t("Trash", "DeletedOneFormat", { 0: first.title })
          : t("Trash", "DeletedManyFormat", { 0: action.entries.length }),
        {
          description: tPlural(t, "Trash", "KeptForDays", days),
          // Longer than the default so a mistake can be noticed.
          durationMs: 9000,
          primary: { label: t("Trash", "Undo"), onClick: () => void undo() },
        },
      )
    },
    [t, invalidate],
  )
}
