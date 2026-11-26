import { useRefreshAfterPresetWrite } from "@/flashcards/presets/api"
import { NumberStepper } from "@/flashcards/presets/controls/NumberStepper"
import { MAX_NEW_PER_DAY, MAX_REVIEWS_PER_DAY } from "@/flashcards/presets/presets"
import { useT } from "@/i18n/useT"

import { useSettingsStore, useSettingValue } from "../../store"
import { SettingRowShell } from "../SettingRowShell"
import { ToggleControl } from "../controls/ToggleControl"

const ENABLED_KEY = "Flashcards.SharedLimit.Enabled"
const NEW_KEY = "Flashcards.SharedLimit.NewPerDay"
const REVIEWS_KEY = "Flashcards.SharedLimit.ReviewsPerDay"
const DEFAULT_NEW = 30
const DEFAULT_REVIEWS = 300

function readCount(stored: string, fallback: number): number {
  const parsed = Number(stored)
  return stored !== "" && Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback
}

/**
 * An optional cap on new cards and reviews for all decks together. The two numbers only show
 * while it is on, and are stored as text like the other numeric settings.
 */
export function SharedLimitRow({
  title,
  description,
  divider,
}: {
  title: string
  description?: string
  divider: boolean
}) {
  const t = useT()
  const enabled = useSettingValue(ENABLED_KEY, false)
  const newPerDay = readCount(useSettingValue(NEW_KEY, ""), DEFAULT_NEW)
  const reviewsPerDay = readCount(useSettingValue(REVIEWS_KEY, ""), DEFAULT_REVIEWS)
  const store = useSettingsStore((s) => s.setValue)
  const refresh = useRefreshAfterPresetWrite()
  // Counts on screen follow the limit, so what is cached from before is dropped.
  const setValue = (key: string, value: string | boolean) => store(key, value).then(refresh)

  const newTitle = t("Settings", "SharedLimitNew")
  const reviewsTitle = t("Settings", "SharedLimitReviews")

  return (
    <>
      <SettingRowShell title={title} description={description} divider={divider || enabled}>
        <ToggleControl checked={enabled} onChange={(next) => void setValue(ENABLED_KEY, next)} label={title} />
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
          <SettingRowShell title={reviewsTitle} divider={divider}>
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
