import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import type { TranslateFn } from "@/i18n/types"
import { reportError } from "@/stores/report-error"
import { toast } from "@/stores/toast"

import { consumeRestoreStatus, type RestoreStatus } from "./backup-api"

export function announceRestoreOutcome(t: TranslateFn, status: RestoreStatus): void {
  if (status.success) {
    toast.success(t("Settings", "RestoreComplete"), {
      description: t("Settings", "RestoreCompleteDescription", {
        folder: status.recoveryDirectoryName ?? "",
      }),
    })
    return
  }

  const discardedDescription =
    status.code === "restore_instance_running"
      ? "RestoreDiscardedInstanceRunning"
      : status.code === "restore_request_invalid"
        ? "RestoreDiscardedRequestInvalid"
        : null
  // No timeout so a failed restore does not vanish before it is read.
  if (discardedDescription) {
    reportError("restore-failed", t("Settings", "RestoreFailed"), {
      description: t("Settings", discardedDescription),
      durationMs: 0,
    })
    return
  }

  reportError("restore-failed", t("Settings", "RestoreRolledBack"), {
    description: t("Settings", "RestoreRolledBackDescription"),
    durationMs: 0,
  })
}

let checked = false

/** Once per page load so a StrictMode remount cannot make the host report twice. */
export function announcePendingRestoreOutcome(): void {
  if (checked) return
  checked = true
  void consumeRestoreStatus()
    .then((status) => {
      if (!status) return
      announceRestoreOutcome(createTranslate(useI18nStore.getState().bundle), status)
    })
    .catch((error: unknown) => {
      console.error("[backup] could not read the restore outcome", error)
    })
}

export function resetRestoreOutcomeCheckForTests(): void {
  checked = false
}
