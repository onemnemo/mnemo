import { lazy, Suspense } from "react"

import { useSettingsDialog } from "@/settings/dialog-store"

const SettingsDialog = lazy(() => import("./SettingsDialog").then((m) => ({ default: m.SettingsDialog })))

export function SettingsHost() {
  const open = useSettingsDialog((s) => s.open)
  return open ? (
    <Suspense fallback={null}>
      <SettingsDialog />
    </Suspense>
  ) : null
}
