import { AppIcon } from "@/components/icon/AppIcon"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { formatDayHeading } from "@/lib/relative-date"

import { minutesFor, type BarState } from "../../run"
import { AnswerCard } from "./AnswerCard"
import { minutesUnit, useLanguage } from "./format"
import { DeckMark, Em, Figure, type BetweenProps } from "./parts"

const CHART_HEIGHT = 144
const BAR_MIN = 10
const BAR_RANGE = 104
const BAR_FILL: Record<BarState, string> = {
  done: "bg-ink-3",
  next: "bg-ink",
  pending: "bg-line",
  skipped: "bg-line-soft",
}

/** One bar per deck, the answers of the deck just finished, then the deck up next or the day's totals. */
export function BetweenSet({ model, tomorrow }: BetweenProps) {
  const t = useT()
  const language = useLanguage()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  const { last, finished, next, results, totals, deckCount, cardsLeft, minutesLeft, bars } = model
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
              <i style={{ height }} className={`block w-full rounded ${BAR_FILL[bar.state]}`} />
            </div>
          )
        })}
      </div>

      <div className="mt-6">
        {last ? (
          <AnswerCard
            mark={
              <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-canvas-sunken">
                <AppIcon name="graduation-cap" size={20} className="text-ink-2" />
              </span>
            }
            caption={formatDayHeading(new Date(), language)}
            title={fc("BetweenSetDone")}
            totals={totals}
          />
        ) : finished ? (
          <AnswerCard
            mark={<DeckMark deck={finished.deck} size={40} />}
            title={fc("BetweenDeckDoneFormat", { 0: finished.deck.name })}
            totals={finished}
          />
        ) : null}
      </div>

      {next ? (
        <div className="mt-6 flex items-center gap-3.5 px-[17px]">
          <DeckMark deck={next} size={40} />
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-medium text-ink-3">{fc("BetweenUpNext")}</div>
            <div className="truncate text-[22px] leading-[1.2] font-bold tracking-[-0.02em] text-ink">{next.name}</div>
          </div>
          <div className="flex shrink-0 gap-6">
            <Figure testId="next-due" value={String(next.due)} label={fc("StudyCounterDue")} tone="due" />
            <Figure
              value={String(minutesFor(next.due, model.secondsPerCard))}
              unit={minutesUnit(fc)}
              label={fc("BetweenTime")}
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}
