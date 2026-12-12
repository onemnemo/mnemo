import { tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"
import { dialog } from "@/stores/dialog"

import { specOf } from "../model/registry"

/** Asks before a type change that leaves values showing empty. `emptied` is null when the rows could not be counted. */
export function askChangeType(t: TranslateFn, type: string, emptied: number | null): Promise<boolean> {
  return dialog.confirm({
    title: t("NotesEditor", "DatabaseChangeTypeTitle", { type: t("NotesEditor", specOf(type)?.labelKey ?? "") }),
    message: emptied === null ? t("NotesEditor", "DatabaseChangeTypeUncounted") : tPlural(t, "NotesEditor", "DatabaseChangeTypeEmpty", emptied),
    confirmLabel: t("NotesEditor", "DatabaseChangeTypeConfirm"),
    cancelLabel: t("Common", "Cancel"),
  })
}
