import { useState } from "react"

import { useSettingsStore } from "@/settings/store"
import { useDialogStore } from "@/stores/dialog"
import { useUpdateStore } from "@/updates/store"

import { BetaNotice } from "./BetaNotice"
import { acknowledgeBetaNotice, needsBetaNotice } from "./beta-notice"

export function BetaNoticeHost() {
  const status = useUpdateStore((s) => s.status)
  const version = status?.version ?? null
  const runningChannel = status?.runningChannel ?? null
  const due = useSettingsStore((s) =>
    needsBetaNotice(s, version !== null && runningChannel !== null ? { version, runningChannel } : null),
  )
  const dialogPending = useDialogStore((s) => s.queue.length > 0)
  // Held here because a failed setting write rolls back and the notice would reappear.
  const [answered, setAnswered] = useState<string | null>(null)

  if (!due || version === null || answered === version) return null

  return (
    <BetaNotice
      version={version}
      suspended={dialogPending}
      onContinue={() => {
        setAnswered(version)
        void acknowledgeBetaNotice(version)
      }}
    />
  )
}
