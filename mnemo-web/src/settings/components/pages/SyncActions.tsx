import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import type { SyncAction } from "@/sync/presentation"

/** Button labels in the Sync namespace. Add to library is counted and worded apart. */
const SYNC_ACTION_KEYS: Record<Exclude<SyncAction, "addToLibrary">, string> = {
  connectGoogle: "ConnectGoogle",
  cancelSignIn: "Cancel",
  probe: "TryAgain",
  syncNow: "SyncNow",
  pause: "PauseSync",
  resume: "ResumeSync",
  disconnectGoogle: "DisconnectGoogle",
  turnOff: "TurnOff",
  confirmDeletes: "ConfirmDeletes",
  disconnect: "Disconnect",
  becomeNewDevice: "BecomeNewDevice",
  retryQuarantined: "RetryQuarantined",
  forgotPassphrase: "ForgotPassphrase",
}

const PRIMARY = new Set<SyncAction>([
  "connectGoogle",
  "syncNow",
  "resume",
  "confirmDeletes",
  "addToLibrary",
  "becomeNewDevice",
])

const QUIET = new Set<SyncAction>(["disconnectGoogle", "turnOff", "disconnect", "forgotPassphrase", "cancelSignIn"])

export function SyncActionButtons({
  actions,
  addItems = 0,
  disabled,
  onAction,
}: {
  actions: readonly SyncAction[]
  addItems?: number
  disabled: boolean
  onAction: (action: SyncAction) => void
}) {
  const t = useT()
  if (actions.length === 0) return null

  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {actions.map((action) => (
        <Button
          key={action}
          size="sm"
          variant={PRIMARY.has(action) ? "solid" : QUIET.has(action) ? "ghost" : "outline"}
          disabled={disabled}
          icon={action === "syncNow" ? <AppIcon name="refresh-cw" size={13} strokeWidth={1.7} /> : undefined}
          onClick={() => onAction(action)}
        >
          {action === "addToLibrary"
            ? tPlural(t, "Sync", { one: "AddItemsOne", many: "AddItemsMany" }, addItems)
            : t("Sync", SYNC_ACTION_KEYS[action])}
        </Button>
      ))}
    </div>
  )
}
