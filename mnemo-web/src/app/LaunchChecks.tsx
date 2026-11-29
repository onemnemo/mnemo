import { useEffect } from "react"

import { reportClientInfo } from "@/app/client-info"
import { checkLegacyInstallWarning } from "@/app/legacy-install-warning"
import { useIdleReady } from "@/lib/useIdleReady"
import { announcePendingRestoreOutcome } from "@/settings/restore-outcome"
import { runLaunchUpdateCheck } from "@/updates/store"

// Waits for the first idle point so it does not take connections from the page's data.
export function LaunchChecks(): null {
  const idle = useIdleReady()

  useEffect(() => {
    if (!idle) return
    // The host answers the legacy check true at most once so every boot may ask.
    checkLegacyInstallWarning()
    announcePendingRestoreOutcome()
    reportClientInfo()
    runLaunchUpdateCheck()
  }, [idle])

  return null
}
