import { useEffect, useRef } from "react"

import { needsBetaNotice } from "@/app/beta-notice"
import { Modal } from "@/components/ui/modal"
import { useT } from "@/i18n/useT"
import { needsOnboarding } from "@/onboarding/first-run"
import { useSettingsStore } from "@/settings/store"
import { useDialogStore } from "@/stores/dialog"
import { dismissInstalledToast, useUpdateStore } from "@/updates/store"

import { baseVersion } from "./changelog"
import { highlightsFor } from "./highlights"
import { decideWhatsNew, WHATS_NEW_SEEN_VERSION_KEY } from "./launch"
import { ReleaseNotesView } from "./ReleaseNotesView"
import { releaseNotesFor } from "./releases"
import { useWhatsNewStore } from "./store"
import { WhatsNewDialog } from "./WhatsNewDialog"

function markSeen(version: string): void {
  void useSettingsStore.getState().setValue(WHATS_NEW_SEEN_VERSION_KEY, baseVersion(version))
}

/**
 * Mounted once. On the first launch after an update it opens the highlights of the new release,
 * and it also serves the release notes dialog that Settings opens. The launch is decided once, from
 * the first moment the settings and the updater's status are both in, so a beta notice that is up
 * at that moment keeps this launch and the dialog waits for the next.
 */
export function WhatsNewHost() {
  const t = useT()
  const surface = useWhatsNewStore((s) => s.surface)
  const status = useUpdateStore((s) => s.status)
  const loaded = useSettingsStore((s) => s.loaded && !s.failed)
  const dialogPending = useDialogStore((s) => s.queue.length > 0)
  const decided = useRef(false)
  // Read when the settings first arrive rather than when the updater does, because setup can
  // finish in between and a new install must not read as an update.
  const freshInstall = useRef<boolean | null>(null)

  useEffect(() => {
    if (decided.current || !loaded) return
    const settings = useSettingsStore.getState()
    freshInstall.current ??= needsOnboarding(settings)
    if (!status || !status.version) return
    const build = { version: status.version, runningChannel: status.runningChannel }
    const highlights = highlightsFor(status.version)
    const decision = decideWhatsNew({
      settings,
      build,
      hasHighlights: highlights.length > 0,
      freshInstall: freshInstall.current,
      betaNoticeDue: needsBetaNotice(settings, build),
    })
    if (decision === "wait") return
    decided.current = true

    if (decision === "show") {
      dismissInstalledToast()
      useWhatsNewStore.getState().open({
        kind: "update",
        version: status.version,
        highlights,
        notes: releaseNotesFor(status.version),
        record: true,
      })
    } else if (decision === "record") {
      markSeen(status.version)
    }
  }, [loaded, status])

  if (!surface) return null
  const close = useWhatsNewStore.getState().close

  if (surface.kind === "update") {
    return (
      <WhatsNewDialog
        version={surface.version}
        highlights={surface.highlights}
        notes={surface.notes}
        suspended={dialogPending}
        onClose={() => {
          if (surface.record) markSeen(surface.version)
          close()
        }}
      />
    )
  }

  const version = status?.version ?? ""
  return (
    <Modal
      open
      bare
      closeButton={false}
      onClose={close}
      title={t("App", "ReleaseNotesTitle")}
      suspended={dialogPending}
      size="md"
      maxHeight="min(480px, 88vh)"
    >
      <ReleaseNotesView version={baseVersion(version)} notes={releaseNotesFor(version)} onClose={close} />
    </Modal>
  )
}
