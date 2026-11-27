import { useEffect, useState } from "react"

import { useT } from "@/i18n/useT"
import { closeWindow, minimizeWindow, onMaximizeChange, toggleMaximizeWindow } from "@/lib/window"

export function useWindowActions() {
  const t = useT()
  const [maximized, setMaximized] = useState(false)
  useEffect(() => onMaximizeChange(setMaximized), [])

  return [
    { key: "minimize", label: t("Topbar", "MinimizeTooltip"), run: minimizeWindow },
    {
      key: "maximize",
      label: maximized ? t("Topbar", "RestoreTooltip") : t("Topbar", "MaximizeTooltip"),
      run: toggleMaximizeWindow,
      maximized,
    },
    { key: "close", label: t("Topbar", "CloseTooltip"), run: closeWindow },
  ] as const
}
