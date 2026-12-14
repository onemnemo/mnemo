import { useT } from "@/i18n/useT"
import { useMotionStore, type MotionPreference } from "@/stores/motion"

import { SelectControl } from "../controls/SelectControl"
import { SettingRowShell } from "../SettingRowShell"

export function ReduceMotionRow({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  const t = useT()
  const preference = useMotionStore((s) => s.preference)
  const set = useMotionStore((s) => s.set)

  const choices: { value: MotionPreference; label: string }[] = [
    { value: "system", label: t("Settings", "MotionSystem") },
    { value: "full", label: t("Settings", "MotionFull") },
    { value: "reduced", label: t("Settings", "MotionReduced") },
  ]

  return (
    <SettingRowShell title={title} description={description}>
      <SelectControl
        size="row"
        variant="ghost"
        label={title}
        value={preference}
        choices={choices}
        onChange={(next) => set(next as MotionPreference)}
      />
    </SettingRowShell>
  )
}
