import { useState } from "react"

import { ApiError } from "@/api/client"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { describeSyncError } from "@/sync/copy"
import type { SyncAction, SyncPanel } from "@/sync/presentation"
import { useSyncStore } from "@/sync/store"

import { SyncActionButtons } from "./SyncActions"
import { SyncPassphraseFields } from "./SyncPassphraseFields"
import { SyncReplaceForm } from "./SyncReplaceForm"

/**
 * A pause sync cannot resolve by itself. Adding this device's items to a different library first
 * tries the key ring this device holds; the host answers `passphrase_required` when that ring does
 * not open the new library, and only then is the passphrase asked for.
 */
export function SyncAttentionPanel({
  panel,
  busy,
  onAction,
  onError,
}: {
  panel: SyncPanel
  busy: boolean
  onAction: (action: SyncAction) => void
  onError: (error: unknown) => void
}) {
  const t = useT()
  const resolve = useSyncStore((state) => state.resolve)
  const [askPassphrase, setAskPassphrase] = useState(false)
  const [replacing, setReplacing] = useState(false)

  async function send(work: () => Promise<void>): Promise<string | undefined> {
    try {
      await work()
      return undefined
    } catch (error) {
      return describeSyncError(t, error)
    }
  }

  function act(action: SyncAction) {
    if (action === "forgotPassphrase") {
      setReplacing(true)
      return
    }
    if (action !== "addToLibrary") {
      onAction(action)
      return
    }
    void resolve({ action: "addToLibrary" }).catch((error: unknown) => {
      if (error instanceof ApiError && error.code === "passphrase_required") setAskPassphrase(true)
      else onError(error)
    })
  }

  if (replacing) return <SyncReplaceForm busy={busy} onClose={() => setReplacing(false)} />

  return (
    <>
      {panel.form === "unlock" ? (
        <SyncPassphraseFields
          choose={false}
          submitLabel={t("Sync", "Unlock")}
          disabled={busy}
          onSubmit={(passphrase) => send(() => resolve({ action: "unlock", passphrase }))}
        />
      ) : null}
      {askPassphrase ? (
        <>
          <p className="mt-3 text-[12.5px] leading-snug text-ink-3">{t("Sync", "AddItemsPassphrase")}</p>
          <SyncPassphraseFields
            choose={false}
            autoFocus
            submitLabel={tPlural(t, "Sync", { one: "AddItemsOne", many: "AddItemsMany" }, panel.addItems ?? 0)}
            disabled={busy}
            onSubmit={(passphrase) => send(() => resolve({ action: "addToLibrary", passphrase }))}
          />
        </>
      ) : null}
      <SyncActionButtons
        actions={askPassphrase ? panel.actions.filter((action) => action !== "addToLibrary") : panel.actions}
        addItems={panel.addItems}
        disabled={busy}
        onAction={act}
      />
    </>
  )
}
