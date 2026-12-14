import { useQueryClient } from "@tanstack/react-query"

import { usePresetsQuery, useRefreshAfterPresetWrite } from "@/flashcards/presets/api"
import { InfoTip } from "@/components/ui/info-tip"
import { overviewKey } from "@/overview/api"

import { useSettingsStore, useSettingValue } from "../../store"
import { SettingRowShell } from "../SettingRowShell"
import { SelectControl } from "../controls/SelectControl"

const SETTING_KEY = "Flashcards.DayStartHour"
const DEFAULT_HOUR = 4

// Plain 24-hour labels since every locale reads 04:00 the same way.
const CHOICES = Array.from({ length: 24 }, (_, hour) => ({
  value: String(hour),
  label: `${String(hour).padStart(2, "0")}:00`,
}))

/** Until one is chosen the row shows the Standard preset hour. The host uses the same hour. */
export function DayStartHourRow({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  const stored = useSettingValue(SETTING_KEY, "")
  const setValue = useSettingsStore((s) => s.setValue)
  const refresh = useRefreshAfterPresetWrite()
  const client = useQueryClient()
  const presets = usePresetsQuery(stored === "")
  const seeded = presets.data?.find((preset) => preset.isStandard)?.nextDayStartsAtHour ?? DEFAULT_HOUR
  const value = CHOICES.some((choice) => choice.value === stored) ? stored : String(seeded)

  return (
    <SettingRowShell
      title={
        <span className="inline-flex items-center gap-1.5">
          {title}
          {description ? <InfoTip label={title}>{description}</InfoTip> : null}
        </span>
      }
    >
      <SelectControl
        size="row"
        variant="ghost"
        value={value}
        choices={CHOICES}
        onChange={(next) =>
          void setValue(SETTING_KEY, next).then(() => {
            // Home caches the day boundary. Its queries must be invalidated.
            void client.invalidateQueries({ queryKey: overviewKey })
            return refresh()
          })
        }
        label={title}
      />
    </SettingRowShell>
  )
}
