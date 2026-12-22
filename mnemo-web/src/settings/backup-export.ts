import { describeError } from "@/api/error-copy"
import { announceExport, chooseExportTarget, exportSaveOptions, saveServerExport } from "@/api/export-file"
import type { TranslateFn } from "@/i18n/types"
import { saveOpenNotes } from "@/notes/save/open-note"
import { toast } from "@/stores/toast"

import { requestBackupExport } from "./backup-api"

export const BACKUP_FILE_EXTENSION = ".mnemo-backup"

export function backupFileName(t: TranslateFn, now = new Date()): string {
  return `${t("Settings", "BackupFileName", { date: now.toISOString().slice(0, 10) })}${BACKUP_FILE_EXTENSION}`
}

/** Only one backup runs at a time across every entry point. */
let inFlight: Promise<void> | null = null

/** The promise never rejects. */
export function createProfileBackup(t: TranslateFn): Promise<void> {
  if (!inFlight) {
    inFlight = runProfileBackup(t).finally(() => {
      inFlight = null
    })
  }
  return inFlight
}

async function runProfileBackup(t: TranslateFn): Promise<void> {
  let progressToastId: string | null = null
  try {
    const request = { fileName: backupFileName(t), ...exportSaveOptions((key) => t("Common", key)) }
    const target = await chooseExportTarget(request)
    if (target.status === "declined") return

    progressToastId = toast.progress(t("Settings", "BackingUp"), { description: request.fileName })
    if (!(await saveOpenNotes())) toast.warning(t("Common", "ExportUnsaved"))
    const outcome = await saveServerExport(request, (grant) => requestBackupExport(grant), target)
    announceExport(
      outcome,
      { title: t("Settings", "BackupComplete"), downloaded: t("Common", "TransferExportFinished") },
      progressToastId,
    )
  } catch (error) {
    const title = t("Settings", "BackupFailed")
    const description = describeError(t, error)
    if (progressToastId) toast.update(progressToastId, { type: "warning", title, description })
    else toast.warning(title, { description })
  }
}
