import { useCallback, useEffect, useState } from "react"

import { describeError } from "@/api/error-copy"
import type { ConflictPolicy } from "@/api/types"
import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

// onEdit resets a Replace to Keep Both so it is asked again after an edit.
export function useConflictChoice() {
  const [conflict, setConflict] = useState<ConflictPolicy>("KeepBoth")
  const onEdit = useCallback(() => setConflict((policy) => (policy === "Replace" ? "KeepBoth" : policy)), [])
  return { conflict, setConflict, onEdit }
}

// The choice was made for an earlier queue so it is forgotten once nothing collides.
export function useResetConflict(collisions: number, setConflict: (policy: ConflictPolicy) => void) {
  useEffect(() => {
    if (collisions === 0) setConflict("KeepBoth")
  }, [collisions, setConflict])
}

export function useExportFormat(available: readonly { formatId: string }[]) {
  const [format, setFormat] = useState<string | null>(null)
  useEffect(() => {
    if (available.length === 0) return
    setFormat((current) =>
      current && available.some((option) => option.formatId === current) ? current : available[0].formatId,
    )
  }, [available])
  return [format, setFormat] as const
}

export function useFormatsErrorToast(query: { isError: boolean; error: unknown }) {
  const t = useT()
  useEffect(() => {
    if (query.isError) {
      toast.warning(t("Common", "ImportFailedTitle"), { description: describeError(t, query.error) })
    }
    // Keyed on the failure alone so a new t does not repeat the toast.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.isError])
}

export function useItemPhrase(module: "Notes" | "Flashcards" | "Mindmap") {
  const t = useT()
  return (count: number) => {
    const noun = t(module, count === 1 ? "TransferNounSingular" : "TransferNounPlural")
    return count === 1
      ? t("Common", "TransferOneItemFormat", { 0: noun })
      : t("Common", "TransferManyItemsFormat", { 0: count, 1: noun })
  }
}
