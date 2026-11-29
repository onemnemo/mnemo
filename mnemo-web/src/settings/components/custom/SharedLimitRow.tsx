import { useRefreshAfterPresetWrite } from "@/flashcards/presets/api"
import { NumberStepper } from "@/flashcards/presets/controls/NumberStepper"
import { MAX_NEW_PER_DAY, MAX_REVIEWS_PER_DAY } from "@/flashcards/presets/presets"
import { useT } from "@/i18n/useT"

import { useSettingsStore, useSettingValue } from "../../store"
import { SettingRowShell } from "../SettingRowShell"
import { Switch } from "@/components/ui/switch"

const ENABLED_KEY = "Flashcards.SharedLimit.Enabled"
const NEW_KEY = "Flashcards.SharedLimit.NewPerDay"
const REVIEWS_KEY = "Flashcards.SharedLimit.ReviewsPerDay"
const DEFAULT_NEW = 30
const DEFAULT_REVIEWS = 300

function readCount(stored: string, fallback: number): number {
  const parsed = Number(stored)
  return stored !== "" && Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback
}

/** Stored as text like the other numeric settings. */
export function SharedLimitRow({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  const t = useT()
  const enabled = useSettingValue(ENABLED_KEY, false)
  const newPerDay = readCount(useSettingValue(NEW_KEY, ""), DEFAULT_NEW)
  const reviewsPerDay = readCount(useSettingValue(REVIEWS_KEY, ""), DEFAULT_REVIEWS)
  const store = useSettingsStore((s) => s.setValue)
  const refresh = useRefreshAfterPresetWrite()
  // Cached counts must be dropped after a limit change.
  const setValue = (key: string, value: string | boolean) => store(key, value).then(refresh)

  const newTitle = t("Settings", "SharedLimitNew")
  const reviewsTitle = t("Settings", "SharedLimitReviews")

  return (
    <>
      <SettingRowShell title={title} description={description}>
        <Switch checked={enabled} onChange={(next) => void setValue(ENABLED_KEY, next)} label={title} />
      </SettingRowShell>
      {enabled ? (
        <>
          <SettingRowShell title={newTitle}>
            <NumberStepper
              value={newPerDay}
              max={MAX_NEW_PER_DAY}
              onChange={(next) => void setValue(NEW_KEY, String(next))}
              label={newTitle}
            />
          </SettingRowShell>
          <SettingRowShell title={reviewsTitle}>
            <NumberStepper
              value={reviewsPerDay}
              max={MAX_REVIEWS_PER_DAY}
              onChange={(next) => void setValue(REVIEWS_KEY, String(next))}
              label={reviewsTitle}
            />
          </SettingRowShell>
        </>
      ) : null}
    </>
  )
}
