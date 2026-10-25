import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { dialog } from "@/stores/dialog"
import { describeSyncError } from "@/sync/copy"
import { useSyncStore } from "@/sync/store"

import { SyncPassphraseFields } from "./SyncPassphraseFields"

/**
 * "Forgot the passphrase?": the only way back into a library whose passphrase is lost. It deletes
 * the cloud copy and uploads this device's library under a new passphrase, so it sends
 * `confirm: true` only from the destructive confirm button.
 */
export function SyncReplaceForm({ busy, onClose }: { busy: boolean; onClose: () => void }) {
  const t = useT()
  const resolve = useSyncStore((state) => state.resolve)

  async function replace(passphrase: string): Promise<string | undefined> {
    const confirmed = await dialog.confirm({
      title: t("Sync", "ReplaceTitle"),
      message: t("Sync", "ReplaceBody"),
      confirmLabel: t("Sync", "ReplaceLibrary"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
      initialFocus: "cancel",
    })
    if (!confirmed) return undefined
    try {
      await resolve({ action: "replaceCloudLibrary", passphrase, confirm: true })
    } catch (error) {
      return describeSyncError(t, error)
    }
    onClose()
    return undefined
  }

  return (
    <div className="mt-4">
      <p className="text-[13.5px] text-ink">{t("Sync", "ReplaceTitle")}</p>
      <p className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{t("Sync", "ReplaceBody")}</p>
      <p className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{t("Sync", "PassphraseWarning")}</p>
      <SyncPassphraseFields
        choose
        destructive
        autoFocus
        submitLabel={t("Sync", "ReplaceLibrary")}
        disabled={busy}
        onSubmit={replace}
      />
      <div className="mt-3">
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>
          {t("Common", "Cancel")}
        </Button>
      </div>
    </div>
  )
}
