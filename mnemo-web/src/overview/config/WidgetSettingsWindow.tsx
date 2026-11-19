import { useT } from "@/i18n/useT"

import { removeWithUndo } from "../removal"
import { useOverviewStore } from "../store"
import { findWidget } from "../widgets/registry"
import { WidgetConfigOverlay } from "./WidgetConfigOverlay"

/**
 * The settings window for whichever tile the store names. The board opens it with
 * `useOverviewStore.getState().openSettings(instanceId)`, from a gear, a badge or a key.
 *
 * Every widget with a manifest gets it, with or without options. A tile whose widget is missing
 * has nothing to show and gets nothing.
 */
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
