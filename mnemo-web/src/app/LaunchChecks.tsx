import { useEffect } from "react"

import { reportClientInfo } from "@/app/client-info"
import { checkLegacyInstallWarning } from "@/app/legacy-install-warning"
import { useIdleReady } from "@/lib/useIdleReady"
import { announcePendingRestoreOutcome } from "@/settings/restore-outcome"
import { runLaunchUpdateCheck } from "@/updates/store"

/**
 * The calls the host needs once per launch but the first screen does not. They wait for the
 * first idle point so they do not take connections from the data the page is loading. Its own
 * component so the idle flip re-renders nothing else.
 */
export function LaunchChecks(): null {
  const idle = useIdleReady()

  useEffect(() => {
    if (!idle) return
    // The host answers the legacy check true at most once ever, so it is safe on every boot.
    checkLegacyInstallWarning()
    // A restore finishes across a restart, and the window reopens wherever the launch lands.
    announcePendingRestoreOutcome()
    // So a report of a blank or broken window has an engine and a user agent in the host log.
    reportClientInfo()
    runLaunchUpdateCheck()
  }, [idle])

  return null
}
