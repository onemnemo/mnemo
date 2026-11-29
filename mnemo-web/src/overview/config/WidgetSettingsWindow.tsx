import { useT } from "@/i18n/useT"

import { removeWithUndo } from "../removal"
import { useOverviewStore } from "../store"
import { findWidget } from "../widgets/registry"
import { WidgetConfigOverlay } from "./WidgetConfigOverlay"

export function WidgetSettingsWindow() {
  const settingsId = useOverviewStore((state) => state.settingsId)
  const instance = useOverviewStore((state) => state.draft.find((widget) => widget.instanceId === settingsId))
  const closeSettings = useOverviewStore((state) => state.closeSettings)
  const applyConfig = useOverviewStore((state) => state.applyConfig)
  const resizeWidget = useOverviewStore((state) => state.resizeWidget)
  const t = useT()

  const registration = instance ? findWidget(instance.widgetId) : undefined
  if (!instance || !registration) return null

  return (
    <WidgetConfigOverlay
      key={instance.instanceId}
      instance={instance}
      manifest={registration.manifest}
      onApply={(values) => applyConfig(instance.instanceId, values)}
      onResize={(size) => resizeWidget(instance.instanceId, size)}
      onRemove={() => removeWithUndo(t, instance.instanceId)}
      onClose={closeSettings}
    />
  )
}
