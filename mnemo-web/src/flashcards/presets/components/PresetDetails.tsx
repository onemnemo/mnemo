import type { ReactNode } from "react"

import type { AutoReveal, LeechAction } from "@/api/types"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { SettingRowShell } from "@/settings/components/SettingRowShell"
import { SelectControl } from "@/settings/components/controls/SelectControl"
import { ToggleControl } from "@/settings/components/controls/ToggleControl"

import { NumberStepper } from "../controls/NumberStepper"
import { RetentionSlider } from "../controls/RetentionSlider"
import { StepsField } from "../controls/StepsField"
import {
  DAY_START_HOURS,
  MAX_LEECH_LAPSES,
  MAX_NEW_PER_DAY,
  MAX_REVIEWS_PER_DAY,
  retentionPercent,
  type PresetDraft,
} from "../presets"
import { PresetOptimizer } from "./PresetOptimizer"

/** The editor for the selected preset: daily limits, scheduling, session behaviour. */
export function PresetDetails({
  draft,
  stepsText,
  stepsInvalid,
  useForDeck,
  onPatch,
  onStepsTextChange,
}: {
  draft: PresetDraft
  stepsText: string
  stepsInvalid: boolean
  /** Set when the dialog is open for a deck and this preset is not the one it will use. */
  useForDeck: { deckName: string | null; onUse: () => void } | null
  onPatch: (patch: Partial<PresetDraft>) => void
  onStepsTextChange: (next: string) => void
}) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  // Plain 24-hour labels rather than localised times: the row is about a boundary, and every
  // locale reads "04:00" the same way.
  const dayStartChoices = DAY_START_HOURS.map((hour) => ({
    value: String(hour),
    label: `${String(hour).padStart(2, "0")}:00`,
  }))

  const lapseActionChoices: { value: LeechAction; label: string }[] = [
    { value: "none", label: fc("ReviewSettingsLapseActionNone") },
    { value: "tag", label: fc("ReviewSettingsLapseActionTag") },
    { value: "suspend", label: fc("ReviewSettingsLapseActionSuspend") },
  ]

  const autoRevealChoices: { value: AutoReveal; label: string }[] = [
    { value: "off", label: fc("ReviewSettingsAutoRevealOff") },
    { value: "five-seconds", label: fc("ReviewSettingsAutoReveal5s") },
    { value: "ten-seconds", label: fc("ReviewSettingsAutoReveal10s") },
  ]

  return (
    <div className="min-w-0 flex-1 overflow-y-auto px-6 pb-2.5 pt-1.5">
      {useForDeck ? (
        <div className="pt-3">
          <Button variant="outline" className="h-8 px-3 text-[12.5px]" onClick={useForDeck.onUse}>
            {useForDeck.deckName
              ? fc("ReviewSettingsUseForDeck", { 0: useForDeck.deckName })
              : fc("ReviewSettingsUseForThisDeck")}
          </Button>
        </div>
      ) : null}
      <Section label={fc("ReviewSettingsDailyLimitsLabel")} first>
        <SettingRowShell title={fc("ReviewSettingsNewPerDayTitle")}>
          <NumberStepper
            value={draft.newPerDay}
            max={MAX_NEW_PER_DAY}
            onChange={(newPerDay) => onPatch({ newPerDay })}
            label={fc("ReviewSettingsNewPerDayTitle")}
          />
        </SettingRowShell>

        <SettingRowShell title={fc("ReviewSettingsMaxReviewsTitle")} divider={false}>
          <NumberStepper
            value={draft.maxReviewsPerDay}
            max={MAX_REVIEWS_PER_DAY}
            onChange={(maxReviewsPerDay) => onPatch({ maxReviewsPerDay })}
            label={fc("ReviewSettingsMaxReviewsTitle")}
          />
        </SettingRowShell>
      </Section>

      <Section label={fc("ReviewSettingsSchedulingLabel")}>
        <SettingRowShell title={fc("ReviewSettingsAlgorithmTitle")}>
          {/* FSRS is the only scheduler, and presets are saved without asking which - the row
              exists to name what is running, as it does on the desktop. The version number is
              not localised: it names a fixed algorithm, not language-dependent content. */}
          <SelectControl
            value="fsrs"
            choices={[{ value: "fsrs", label: "FSRS-6" }]}
            onChange={() => undefined}
            label={fc("ReviewSettingsAlgorithmTitle")}
          />
        </SettingRowShell>

        <SettingRowShell
          title={fc("ReviewSettingsRetentionTitle")}
          description={fc("ReviewSettingsRetentionDescription")}
        >
          <RetentionSlider
            percent={retentionPercent(draft.desiredRetention)}
            onChange={(percent) => onPatch({ desiredRetention: percent / 100 })}
            label={fc("ReviewSettingsRetentionTitle")}
          />
        </SettingRowShell>

        <SettingRowShell
          title={fc("ReviewSettingsLearningStepsTitle")}
          description={fc("ReviewSettingsLearningStepsDescription")}
        >
          <StepsField
            value={stepsText}
            invalid={stepsInvalid}
            onChange={onStepsTextChange}
            label={fc("ReviewSettingsLearningStepsTitle")}
          />
        </SettingRowShell>

        <SettingRowShell
          title={fc("ReviewSettingsDayStartTitle")}
          description={fc("ReviewSettingsDayStartDescription")}
        >
          <SelectControl
            value={String(draft.nextDayStartsAtHour)}
            choices={dayStartChoices}
            onChange={(value) => onPatch({ nextDayStartsAtHour: Number(value) })}
            label={fc("ReviewSettingsDayStartTitle")}
          />
        </SettingRowShell>

        <SettingRowShell
          title={fc("ReviewSettingsLapseLimitTitle")}
          description={fc("ReviewSettingsLapseLimitDescription")}
        >
          <NumberStepper
            value={draft.leechThreshold}
            min={1}
            max={MAX_LEECH_LAPSES}
            onChange={(leechThreshold) => onPatch({ leechThreshold })}
            label={fc("ReviewSettingsLapseLimitTitle")}
          />
        </SettingRowShell>

        <SettingRowShell title={fc("ReviewSettingsLapseActionTitle")} divider={false}>
          <SelectControl
            value={draft.leechAction}
            choices={lapseActionChoices}
            onChange={(value) => onPatch({ leechAction: value as LeechAction })}
            label={fc("ReviewSettingsLapseActionTitle")}
          />
        </SettingRowShell>
      </Section>

      <Section label={fc("ReviewSettingsMemoryLabel")}>
        {/* Keyed on the preset so a result found for one is never left on screen beside another. */}
        <PresetOptimizer key={draft.serverId ?? draft.key} presetId={draft.serverId} />
      </Section>

      <Section label={fc("ReviewSettingsSessionLabel")}>
        <SettingRowShell title={fc("ReviewSettingsShuffleTitle")}>
          <ToggleControl
            checked={draft.shuffleOrder}
            onChange={(shuffleOrder) => onPatch({ shuffleOrder })}
            label={fc("ReviewSettingsShuffleTitle")}
          />
        </SettingRowShell>

        <SettingRowShell
          title={fc("ReviewSettingsBuryTitle")}
          description={fc("ReviewSettingsBuryHint")}
        >
          <ToggleControl
            checked={draft.buryRelated}
            onChange={(buryRelated) => onPatch({ buryRelated })}
            label={fc("ReviewSettingsBuryTitle")}
          />
        </SettingRowShell>

        <SettingRowShell title={fc("ReviewSettingsAutoRevealTitle")} divider={false}>
          <SelectControl
            value={draft.autoReveal}
            choices={autoRevealChoices}
            onChange={(value) => onPatch({ autoReveal: value as AutoReveal })}
            label={fc("ReviewSettingsAutoRevealTitle")}
          />
        </SettingRowShell>
      </Section>
    </div>
  )
}

function Section({
  label,
  first = false,
  children,
}: {
  label: string
  first?: boolean
  children: ReactNode
}) {
  return (
    <section className={first ? "pt-3" : "pt-5"}>
      <div className="pb-1 text-[12.5px] font-medium text-ink-3">{label}</div>
      {children}
    </section>
  )
}
