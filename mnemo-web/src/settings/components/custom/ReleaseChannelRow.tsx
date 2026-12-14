import { useT } from "@/i18n/useT"
import type { TranslateFn } from "@/i18n/types"
import { useUpdateStore } from "@/updates/store"
import { UpdateChannel, type UpdateChannelName } from "@/updates/types"

import { useSettingsStore, useSettingValue } from "../../store"
import { SettingRowShell } from "../SettingRowShell"
import { SelectControl, type SelectChoice } from "../controls/SelectControl"

const SETTING_KEY = "Updates.Channel"

export function ReleaseChannelRow({
  title,
}: {
  title: string
  description?: string
}) {
  const t = useT()
  const selected = useSettingValue(SETTING_KEY, UpdateChannel.Stable) as UpdateChannelName
  const runningChannel = useUpdateStore((s) => s.status?.runningChannel)
  const setValue = useSettingsStore((s) => s.setValue)

  async function choose(next: string) {
    await setValue(SETTING_KEY, next)
    // The host drops what the old channel found so the status must refresh.
    await useUpdateStore.getState().refresh()
  }

  return (
    <SettingRowShell title={title} description={describe(selected, t)}>
      <SelectControl
        size="row"
        variant="ghost"
        value={selected}
        choices={choices(selected, runningChannel, t)}
        onChange={(next) => void choose(next)}
        label={title}
      />
    </SettingRowShell>
  )
}

function choices(
  selected: UpdateChannelName,
  running: UpdateChannelName | undefined,
  t: TranslateFn,
): SelectChoice[] {
  const offered: SelectChoice[] = [
    { value: UpdateChannel.Stable, label: t("Settings", "ReleaseChannelStable") },
    { value: UpdateChannel.Beta, label: t("Settings", "ReleaseChannelBeta") },
  ]

  if (selected === UpdateChannel.Nightly || running === UpdateChannel.Nightly)
    offered.push({ value: UpdateChannel.Nightly, label: t("Settings", "ReleaseChannelNightly") })

  return offered
}

function describe(selected: UpdateChannelName, t: TranslateFn): string {
  switch (selected) {
    case UpdateChannel.Beta:
      return t("Settings", "ReleaseChannelBetaDescription")
    case UpdateChannel.Nightly:
      return t("Settings", "ReleaseChannelNightlyDescription")
    default:
      return t("Settings", "ReleaseChannelStableDescription")
  }
}
