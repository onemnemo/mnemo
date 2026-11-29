import { useCallback, useRef, useState } from "react"

import { useT } from "@/i18n/useT"

import { createProfileBackup } from "./backup-export"

export interface ProfileBackupControl {
  busy: boolean
  label: string
  start: () => void
}

/** The ref guards because a second press can land before the render disables the button. */
export function useProfileBackup(): ProfileBackupControl {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)

  const start = useCallback(() => {
    if (running.current) return
    running.current = true
    setBusy(true)
    void createProfileBackup(t).finally(() => {
      running.current = false
      setBusy(false)
    })
  }, [t])

  return { busy, label: t("Settings", busy ? "BackingUp" : "BackUp"), start }
}
