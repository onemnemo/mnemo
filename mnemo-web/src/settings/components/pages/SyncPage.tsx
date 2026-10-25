import { useEffect, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { tPlural } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"
import { describeSyncError, renderSyncCopy } from "@/sync/copy"
import { describeSync, type SyncAction, type SyncCopy, type SyncPanel } from "@/sync/presentation"
import { useSyncStore } from "@/sync/store"

import { Section } from "../kit"
import { SyncActionButtons } from "./SyncActions"
import { SyncAttentionPanel } from "./SyncAttentionPanel"
import { SyncSetupPanel } from "./SyncSetupPanel"

/** Relative times on the page ("Last synced 3 minutes ago") are redrawn this often. */
const CLOCK_TICK_MS = 30_000

export function SyncPage() {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  const status = useSyncStore((state) => state.status)
  const busy = useSyncStore((state) => state.busy)
  const now = useNow()

  useEffect(() => {
    void useSyncStore.getState().refresh()
  }, [])

  if (!status) return null

  const panel = describeSync(status)
  const panelKey = [status.availability, status.state, status.cloud, status.pause?.reason ?? ""].join(":")

  function report(error: unknown) {
    toast.warning(t("Sync", "ActionFailed"), { description: describeSyncError(t, error) })
  }

  function onAction(action: SyncAction) {
    void runAction(action).catch(report)
  }

  async function runAction(action: SyncAction): Promise<void> {
    const store = useSyncStore.getState()
    switch (action) {
      case "connectGoogle":
        return store.connect()
      case "cancelSignIn":
        return store.cancelSignIn()
      case "probe":
        return store.probe()
      case "syncNow":
        return store.syncNow()
      case "pause":
        return store.setPaused(true)
      case "resume":
        return store.setPaused(false)
      case "disconnectGoogle":
        return store.disconnectGoogle()
      case "turnOff":
      case "disconnect":
        return store.turnOff(false)
      case "becomeNewDevice":
        return store.resolve({ action: "becomeNewDevice" })
      case "retryQuarantined":
        return store.resolve({ action: "retryQuarantined" })
      case "confirmDeletes": {
        const confirmed = await dialog.confirm({
          title: t("Sync", "ConfirmDeletesTitle"),
          message: t("Sync", "ConfirmDeletesBody"),
          confirmLabel: t("Sync", "ConfirmDeletes"),
          cancelLabel: t("Common", "Cancel"),
          destructive: true,
          initialFocus: "cancel",
        })
        if (confirmed) await store.resolve({ action: "confirmDeletes" })
        return
      }
      case "addToLibrary":
      case "forgotPassphrase":
        // Owned by the panels, which hold the passphrase form these may need.
        return
    }
  }

  return (
    <>
      <Section>
        <div className="py-3">
          <PanelText panel={panel} render={(copy) => renderSyncCopy(copy, t, language, now)} />
          {/* Keyed by where sync stands, so a typed passphrase or an open replace form never
              carries over into a different state. */}
          {panel.view === "setup" ? (
            <SyncSetupPanel key={panelKey} panel={panel} busy={busy} onAction={onAction} />
          ) : panel.view === "attention" ? (
            <SyncAttentionPanel key={panelKey} panel={panel} busy={busy} onAction={onAction} onError={report} />
          ) : (
            <SyncActionButtons actions={panel.actions} disabled={busy} onAction={onAction} />
          )}
        </div>
      </Section>

      {panel.quarantined ? (
        <Section>
          <div className="py-3">
            <p className="text-[13.5px] text-ink">
              {tPlural(t, "Sync", { one: "QuarantinedOne", many: "QuarantinedMany" }, panel.quarantined)}
            </p>
            <SyncActionButtons actions={["retryQuarantined"]} disabled={busy} onAction={onAction} />
          </div>
        </Section>
      ) : null}
    </>
  )
}

function PanelText({ panel, render }: { panel: SyncPanel; render: (copy: SyncCopy) => string }) {
  const t = useT()
  const lines = panel.body.map((copy, index) => ({ key: `${index}:${copy.key}`, text: render(copy) }))
  const heading = panel.title ? t("Sync", panel.title) : lines[0]?.text
  const details = panel.title ? lines : lines.slice(1)

  return (
    <div role="status" aria-live="polite" className="flex items-start gap-2">
      {panel.view === "attention" ? (
        <AppIcon name="triangle-alert" size={15} strokeWidth={1.7} className="mt-0.5 shrink-0 text-danger" />
      ) : panel.spinning ? (
        <AppIcon name="loader-circle" size={15} strokeWidth={1.7} className="mt-0.5 shrink-0 animate-spin text-ink-icon" />
      ) : null}
      <div className="min-w-0">
        <p className="text-[13.5px] text-ink">{heading}</p>
        {details.map((line) => (
          <p key={line.key} className="mt-0.5 text-[12.5px] leading-snug text-ink-3">
            {line.text}
          </p>
        ))}
      </div>
    </div>
  )
}

/** Read on every render, so a new status is never worded against a clock up to a tick old. */
function useNow(): number {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), CLOCK_TICK_MS)
    return () => window.clearInterval(timer)
  }, [])
  return Date.now()
}
