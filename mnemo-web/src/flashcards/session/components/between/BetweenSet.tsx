import { AppIcon } from "@/components/icon/AppIcon"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { formatDayHeading } from "@/lib/relative-date"

import { firstTryPercent, minutesFor, minutesOf, type BarState, type RunDeck } from "../../run"
import { minutesUnit, shortDate, useLanguage } from "./format"
import { DeckMark, Em, type BetweenProps } from "./parts"

const CHART_HEIGHT = 150
const BAR_MIN = 10
const BAR_RANGE = 118
const BAR_FILL: Record<BarState, string> = {
  done: "bg-ink-4",
  next: "bg-ink",
  pending: "bg-line",
  skipped: "bg-line-soft",
}

/** One bar per deck in the set, tall by cards due, then the deck up next or the day's totals. */
export function BetweenSet({ model, folderNames, tomorrow }: BetweenProps) {
  const t = useT()
  const language = useLanguage()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const unit = minutesUnit(fc)

  const { last, next, results, totals, deckCount, cardsLeft, minutesLeft } = model
  const bars = model.bars
  const tallest = Math.max(1, ...bars.map((b) => b.weight))

  return (
    <div className="flex w-full flex-col">
      <div className="mb-3.5 flex items-baseline gap-5 text-[13px] text-ink-3">
        <span>
          <Em
            text={tPlural(t, "Flashcards", { one: "BetweenDecksDoneOne", many: "BetweenDecksDoneMany" }, deckCount, {
              0: results.length,
            })}
            value={results.length}
          />
        </span>
        {last ? (
          tomorrow ? (
            <span className="ml-auto">
              <Em
                text={tPlural(t, "Flashcards", { one: "BetweenDueTomorrowOne", many: "BetweenDueTomorrowMany" }, tomorrow)}
                value={tomorrow}
              />
            </span>
          ) : null
        ) : (
          <>
            <span className="ml-auto">
              <Em
                text={tPlural(t, "Flashcards", { one: "BetweenCardsLeftOne", many: "BetweenCardsLeftMany" }, cardsLeft)}
                value={cardsLeft}
              />
            </span>
            <span>
              <Em text={fc("EstimatedMinutesFormat", { 0: minutesLeft })} value={minutesLeft} />
            </span>
          </>
        )}
      </div>

      <div className="flex items-end gap-[5px] border-b border-line" style={{ height: CHART_HEIGHT }}>
        {bars.map((bar) => {
          const height = Math.round(BAR_MIN + BAR_RANGE * Math.sqrt(bar.weight / tallest))
          return (
            <div key={bar.deck.id} title={bar.deck.name} className="relative max-w-10 min-w-0 flex-1">
              {bar.state === "next" ? (
                <span
                  style={{ bottom: height + 8 }}
                  className="absolute left-1/2 flex -translate-x-1/2 flex-col items-center gap-[3px] text-[12px] font-semibold whitespace-nowrap text-ink"
                >
                  {fc("BetweenNext")}
                  <i className="size-0 border-x-4 border-t-[5px] border-x-transparent border-t-ink" />
                </span>
              ) : null}
              <i
                style={{ height }}
                className={`block w-full rounded ${BAR_FILL[bar.state]}`}
              />
            </div>
          )
        })}
      </div>

      <div className="mt-11 flex items-center gap-4">
        {last ? (
          <span className="grid size-14 shrink-0 place-items-center rounded-[10px] bg-canvas-sunken">
            <AppIcon name="graduation-cap" size={24} className="text-ink-2" />
          </span>
        ) : (
          <DeckMark deck={next} size={56} />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-medium text-ink-3">
            {last ? formatDayHeading(new Date(), language) : fc("BetweenUpNext")}
          </div>
          <div className="truncate text-[30px] leading-[1.15] font-bold tracking-[-0.022em] text-ink">
            {last ? fc("BetweenSetDone") : (next?.name ?? "")}
          </div>
        </div>
      </div>

      <div className="mt-[22px] grid grid-cols-4 gap-3 border-t border-line-soft pt-[18px]">
        {last ? (
          <>
            <Stat label={fc("BetweenCards")} value={String(totals.cards)} />
            <Stat label={fc("BetweenTime")} value={String(minutesOf(totals.seconds))} unit={unit} />
            <Stat label={fc("BetweenFirstTry")} value={String(firstTryPercent(totals.firstTry, totals.cards))} unit="%" />
            <Stat label={fc("GradeAgain")} value={String(totals.grades.again)} tone="danger" />
          </>
        ) : next ? (
          <NextStats
            next={next}
            folder={next.folderId ? folderNames.get(next.folderId) : undefined}
            minutes={minutesFor(next.due, model.secondsPerCard)}
            unit={unit}
            fc={fc}
            language={language}
          />
        ) : null}
      </div>
    </div>
  )
}

function NextStats({
  next,
  folder,
  minutes,
  unit,
  fc,
  language,
}: {
  next: RunDeck
  folder: string | undefined
  minutes: number
  unit: string
  fc: (key: string) => string
  language: string
}) {
  return (
    <>
      <Stat label={fc("StudyCounterDue")} value={String(next.due)} tone="due" />
      {folder ? <Stat label={fc("BetweenFolder")} value={folder} /> : null}
      <Stat label={fc("BetweenLastStudied")} value={shortDate(next.lastStudied, language) ?? fc("BetweenNever")} />
      <Stat label={fc("BetweenTime")} value={String(minutes)} unit={unit} />
    </>
  )
}

function Stat({
  label,
  value,
  unit,
  tone,
}: {
  label: string
  value: string
  unit?: string
  tone?: "due" | "danger"
}) {
  const color = tone === "due" ? "text-due" : tone === "danger" ? "text-danger" : "text-ink"
  return (
    <div className="min-w-0">
      <div className="text-[12.5px] text-ink-3">{label}</div>
      <div className={`mt-0.5 truncate text-[20px] font-semibold tracking-[-0.012em] tabular-nums ${color}`}>
        {value}
        {unit ? <span className="ml-1 text-[14px] font-medium tracking-normal text-ink-3">{unit}</span> : null}
      </div>
    </div>
  )
}
