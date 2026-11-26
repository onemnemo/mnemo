import { useQueryClient } from "@tanstack/react-query"

import { usePresetsQuery, useRefreshAfterPresetWrite } from "@/flashcards/presets/api"
import { InfoTip } from "@/components/ui/info-tip"
import { overviewKey } from "@/overview/api"

import { useSettingsStore, useSettingValue } from "../../store"
import { SettingRowShell } from "../SettingRowShell"
import { SelectControl } from "../controls/SelectControl"

const SETTING_KEY = "Flashcards.DayStartHour"
const DEFAULT_HOUR = 4

// Plain 24-hour labels rather than localised times: every locale reads "04:00" the same way.
const CHOICES = Array.from({ length: 24 }, (_, hour) => ({
  value: String(hour),
  label: `${String(hour).padStart(2, "0")}:00`,
}))

/**
 * The hour a study day rolls over at, for every deck. Until it is chosen the row shows what the
 * Standard preset holds, which is what the host uses in that case.
 */
export function DayStartHourRow({
  title,
  description,
  divider,
}: {
  title: string
  description?: string
  divider: boolean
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
      divider={divider}
    >
      <SelectControl
        size="row"
        value={value}
        choices={CHOICES}
        onChange={(next) =>
          void setValue(SETTING_KEY, next).then(() => {
            // Home reads the day boundary from its own cache, and every day window hangs off it.
            void client.invalidateQueries({ queryKey: overviewKey })
            return refresh()
          })
        }
        label={title}
      />
    </SettingRowShell>
  )
}
