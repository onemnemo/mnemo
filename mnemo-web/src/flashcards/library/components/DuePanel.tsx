import type { DueCountsDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuItem, MenuSectionLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu"
import { formatCount, pluralKey } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import { MixBar } from "../../bits"
import { aroundCount } from "../../count-label"
import type { AheadChoice, AheadOptions } from "../ahead-target"
import { estimatedMinutes } from "../tree"

/** Today's work and the button that starts it, or the study ahead menu once caught up. */
export function DuePanel({
  due,
  ahead,
  onStudy,
  onAhead,
}: {
  due: DueCountsDto
  /** The decks a caught-up library studies ahead in, per window, or null while they load. */
  ahead: AheadOptions | null
  onStudy: () => void
  onAhead: (deckId: string, days: 3 | 7) => void
}) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  if (due.total === 0) return <CaughtUpBox ahead={ahead} onAhead={onAhead} />

  const legend = [
    { fill: "bg-state-due", format: "SummaryReviewFormat", value: due.due },
    { fill: "bg-state-learn", format: "SummaryLearnFormat", value: due.learning },
    { fill: "bg-state-new", format: "SummaryNewFormat", value: due.new },
  ] as const

  return (
    <div className="grid gap-3.5 rounded-xl bg-canvas-sunken px-5.5 py-5">
      <div className="flex items-center gap-3.5">
        <span className="text-[30px] leading-none font-[650] tracking-[-0.02em] tabular-nums text-ink">
          {formatCount(due.total)}
        </span>
        <span className="text-[14px] text-ink-2">{fc("DuePanelCardsDueToday")}</span>
        <span className="flex-1" />
        <Button onClick={onStudy} icon={<AppIcon name="common/play-filled" size={13} />} className="h-9 shrink-0 px-3.5">
          {fc("StudyAll")}
        </Button>
      </div>

      <MixBar counts={due} />

      <div className="flex flex-wrap items-center gap-x-5.5 gap-y-1 text-[13px] text-ink-3">
        {legend.map((item) => {
          const [before, after] = aroundCount((marker) => fc(item.format, { 0: marker }))
          return (
            <span key={item.format} className="flex items-center gap-1.5">
              <span className={`size-[7px] rounded-full ${item.fill}`} />
              <span>
                {before}
                <b className="font-semibold tabular-nums text-ink">{formatCount(item.value)}</b>
                {after}
              </span>
            </span>
          )
        })}
        <span className="flex-1" />
        <span>{fc("EstimatedMinutesFormat", { 0: estimatedMinutes(due.total) })}</span>
      </div>
    </div>
  )
}

function CaughtUpBox({ ahead, onAhead }: { ahead: AheadOptions | null; onAhead: (deckId: string, days: 3 | 7) => void }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  const line = (() => {
    if (!ahead) return null
    const [count, one, many] =
      ahead.tomorrow > 0
        ? ([ahead.tomorrow, "CaughtUpTomorrowOne", "CaughtUpTomorrowMany"] as const)
        : ([ahead.week, "CaughtUpWeekOne", "CaughtUpWeekMany"] as const)
    return count > 0 ? fc(pluralKey({ one, many }, count), { count: formatCount(count) }) : fc("CaughtUpNothingAhead")
  })()

  const rows = (choices: readonly AheadChoice[], days: 3 | 7) =>
    choices.map((choice) => (
      <MenuItem
        key={choice.deckId}
        hint={formatCount(choice.count)}
        leading={
          <span aria-hidden className="grid size-[15px] shrink-0 place-items-center text-[13px] leading-none">
            {choice.icon ? choice.icon : <AppIcon name="square-stack" size={15} className="text-ink-icon" />}
          </span>
        }
        onSelect={() => onAhead(choice.deckId, days)}
      >
        {choice.deckName}
      </MenuItem>
    ))

  return (
    <section className="grid grid-cols-[1fr_auto] items-center gap-x-7 rounded-xl bg-canvas-sunken px-5.5 py-5">
      <div className="min-w-0">
        <p className="flex items-center gap-2.5 text-[26px] leading-[1.1] font-bold tracking-[-0.025em] text-ink">
          <AppIcon name="circle-check" size={26} className="shrink-0 text-tone-green" />
          {fc("CaughtUpTitle")}
        </p>
        {line ? <p className="mt-2 text-[13.5px] text-ink-3">{line}</p> : null}
      </div>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="quiet" disabled={!ahead || ahead.week === 0} trailing={<AppIcon name="common/chevron-down" size={13} />}>
            {fc("StudyAheadMenu")}
          </Button>
        </MenuTrigger>
        <MenuContent align="end" className="w-[280px] min-w-0">
          {ahead && ahead.three.length > 0 ? (
            <>
              <MenuSectionLabel>{fc("StudyAheadNext3Days")}</MenuSectionLabel>
              {rows(ahead.three, 3)}
            </>
          ) : null}
          {ahead && ahead.three.length > 0 && ahead.seven.length > 0 ? <MenuSeparator /> : null}
          {ahead && ahead.seven.length > 0 ? (
            <>
              <MenuSectionLabel>{fc("StudyAheadNext7Days")}</MenuSectionLabel>
              {rows(ahead.seven, 7)}
            </>
          ) : null}
          <p className="m-1 rounded-md bg-canvas-sunken px-2 py-[7px] text-[12px] text-ink-3">{fc("StudyAheadNote")}</p>
        </MenuContent>
      </Menu>
    </section>
  )
}
