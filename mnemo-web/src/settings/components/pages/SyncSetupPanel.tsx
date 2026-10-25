import { useState } from "react"

import { useT } from "@/i18n/useT"
import { describeSyncError } from "@/sync/copy"
import type { SyncAction, SyncPanel } from "@/sync/presentation"
import { useSyncStore } from "@/sync/store"

import { SyncActionButtons } from "./SyncActions"
import { SyncPassphraseFields } from "./SyncPassphraseFields"
import { SyncReplaceForm } from "./SyncReplaceForm"

/**
 * Getting from nothing to a linked library: connect Google, then create a library or join the one
 * the account already has. "Forgot the passphrase?" swaps the join form for the replace flow.
 */
export function SyncSetupPanel({
  panel,
  busy,
  onAction,
}: {
  panel: SyncPanel
  busy: boolean
  onAction: (action: SyncAction) => void
}) {
  const t = useT()
  const enable = useSyncStore((state) => state.enable)
  const [replacing, setReplacing] = useState(false)

  async function send(work: () => Promise<void>): Promise<string | undefined> {
    try {
      await work()
      return undefined
    } catch (error) {
      return describeSyncError(t, error)
    }
  }

  if (replacing) return <SyncReplaceForm busy={busy} onClose={() => setReplacing(false)} />

  return (
    <>
      {panel.form === "create" ? (
        <SyncPassphraseFields
          choose
          submitLabel={t("Sync", "CreateLibrary")}
          disabled={busy}
          onSubmit={(passphrase) => send(() => enable("create", passphrase))}
        />
      ) : null}
      {panel.form === "join" ? (
        <SyncPassphraseFields
          choose={false}
          submitLabel={t("Sync", "JoinLibrary")}
          disabled={busy}
          onSubmit={(passphrase) => send(() => enable("join", passphrase))}
        />
      ) : null}
      <SyncActionButtons
        actions={panel.actions}
        disabled={busy}
        onAction={(action) => (action === "forgotPassphrase" ? setReplacing(true) : onAction(action))}
      />
    </>
  )
}
