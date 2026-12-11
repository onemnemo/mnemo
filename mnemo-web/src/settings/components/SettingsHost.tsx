import { lazyView } from "@/lib/lazy-view"
import { useSettingsDialog } from "@/settings/dialog-store"

const SettingsDialog = lazyView(() => import("./SettingsDialog").then((m) => m.SettingsDialog))

export function SettingsHost() {
  const open = useSettingsDialog((s) => s.open)
  return open ? <SettingsDialog /> : null
}
