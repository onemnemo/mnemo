import { describeError } from "@/api/error-copy"
import { announceExport, exportFileName, exportSaveOptions, type ExportOutcome, type ExportRequest } from "@/api/export-file"
import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

interface ExportFile {
  /** The name of the exported file. Null uses the fallback name. */
  name: string | null
  fallback: string
  extension: string
}

/** Runs the export of a transfer dialog, shows the result and closes the dialog. */
export function useExportRun(setBusy: (busy: boolean) => void, onClose: () => void) {
  const t = useT()
  const common = (key: string) => t("Common", key)

  return async ({ name, fallback, extension }: ExportFile, send: (request: ExportRequest) => Promise<ExportOutcome>): Promise<void> => {
    setBusy(true)
    try {
      const outcome = await send({ ...exportSaveOptions(common), fileName: exportFileName(name, fallback, extension) })
      const told = announceExport(outcome, { title: common("ExportCompleteTitle"), downloaded: common("TransferExportFinished") })
      // Closing after a dismissed chooser would read as done for a file that does not exist.
      if (told) onClose()
    } catch (error) {
      toast.warning(common("ExportFailedTitle"), { description: describeError(t, error) ?? common("TransferExportFailed") })
    } finally {
      setBusy(false)
    }
  }
}
