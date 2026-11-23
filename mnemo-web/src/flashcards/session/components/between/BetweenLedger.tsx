import type { ReactNode } from "react"

import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { firstTryPercent, minutesFor, minutesOf, sumTotals, type DeckResult } from "../../run"
import { DeckMark, type BetweenProps } from "./parts"

const COLUMNS = "grid grid-cols-[minmax(0,1fr)_84px_96px_96px] items-center px-3.5"
const SHOWN_AFTER = 5
const SHOWN_AT_END = 8

/** The set as a table: what is done, what is next, and what is still to come. */
export function BetweenLedger({ model, tomorrow }: BetweenProps) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const min = (minutes: number) => fc("BetweenMinutesFormat", { 0: minutes })
  const decksLabel = (n: number) => tPlural(t, "Flashcards", { one: "DeckCountOne", many: "DeckCountMany" }, n)
  const moreLabel = (n: number) => tPlural(t, "Flashcards", { one: "BetweenMoreDecksOne", many: "BetweenMoreDecksMany" }, n)

  const { last, finished, results, pending, totals, cardsLeft, minutesLeft, secondsPerCard } = model
  const percent = (r: { firstTry: number; cards: number }) => `${String(firstTryPercent(r.firstTry, r.cards))}%`

  const shownResults = results.slice(0, SHOWN_AT_END)
  const hiddenResults = results.slice(SHOWN_AT_END)
  const hiddenTotals = sumTotals(hiddenResults)
  const upcoming = pending.slice(0, 1 + SHOWN_AFTER)
  const hiddenPending = pending.slice(1 + SHOWN_AFTER)
  const hiddenDue = hiddenPending.reduce((sum, d) => sum + d.due, 0)

  return (
    <div className="flex w-full flex-col">
      <div className="mb-4 flex items-baseline">
        <span className="truncate text-[20px] font-semibold tracking-[-0.012em] text-ink">
          {last ? fc("BetweenSetDone") : fc("BetweenDeckDoneFormat", { 0: finished?.deck.name ?? "" })}
        </span>
        <span className="ml-auto shrink-0 pl-4 text-[13px] text-ink-3">
          {last
            ? tomorrow
              ? tPlural(t, "Flashcards", { one: "BetweenDueTomorrowOne", many: "BetweenDueTomorrowMany" }, tomorrow)
              : ""
            : tPlural(t, "Flashcards", { one: "BetweenCardsLeftOne", many: "BetweenCardsLeftMany" }, cardsLeft)}
        </span>
      </div>

      <div role="table" className="overflow-hidden rounded-xl shadow-[0_0_0_1px_var(--line)]">
        <div role="row" className={cn(COLUMNS, "h-9 text-[12.5px] text-ink-3 [&>span:not(:first-child)]:text-right")}>
          <span role="columnheader">{fc("BetweenColDeck")}</span>
          <span role="columnheader">{fc("BetweenCards")}</span>
          <span role="columnheader">{fc("BetweenTime")}</span>
          <span role="columnheader">{fc("BetweenFirstTry")}</span>
        </div>

        {last ? null : (
          <Group
            label={fc("BetweenGroupDone")}
            note={decksLabel(results.length)}
            cards={String(totals.cards)}
            time={min(minutesOf(totals.seconds))}
            score={percent(totals)}
          />
        )}
        {shownResults.map((r) => (
          <Line key={r.deck.id} deck={r.deck} cards={String(r.cards)} time={min(minutesOf(r.seconds))} score={percent(r)} />
        ))}
        {hiddenResults.length > 0 ? (
          <Summary
            label={moreLabel(hiddenResults.length)}
            cards={String(hiddenTotals.cards)}
            time={min(minutesOf(hiddenTotals.seconds))}
            score={percent(hiddenTotals)}
          />
        ) : null}

        {last ? null : (
          <>
            <Group
              label={fc("BetweenUpNext")}
              note={decksLabel(pending.length)}
              cards={String(cardsLeft)}
              time={min(minutesLeft)}
            />
            {upcoming.map((d, i) => (
              <Line
                key={d.id}
                deck={d}
                cards={String(d.due)}
                time={min(minutesFor(d.due, secondsPerCard))}
                next={i === 0}
              />
            ))}
            {hiddenPending.length > 0 ? (
              <Summary
                label={moreLabel(hiddenPending.length)}
                cards={String(hiddenDue)}
                time={min(minutesFor(hiddenDue, secondsPerCard))}
              />
            ) : null}
          </>
        )}

        {last ? (
          <div role="row" className={cn(COLUMNS, "h-12 border-t border-line text-[13.5px] font-semibold text-ink [&>span:not(:first-child)]:text-right [&>span]:tabular-nums")}>
            <span role="cell">
              {fc("BetweenTotal")}
              <span className="ml-2.5 font-medium text-ink-3">{decksLabel(results.length)}</span>
            </span>
            <span role="cell">{totals.cards}</span>
            <span role="cell">{min(minutesOf(totals.seconds))}</span>
            <span role="cell">{percent(totals)}</span>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function Group({ label, note, cards, time, score }: { label: string; note: string; cards: string; time: string; score?: string }) {
  return (
    <div role="row"
      className={cn(
        COLUMNS,
        "h-[38px] border-t border-line-soft bg-canvas-sunken text-[12.5px] font-medium text-ink-3 first:border-t-0",
        "[&>span:not(:first-child)]:text-right [&>span]:tabular-nums",
      )}
    >
      <span role="cell">
        {label}
        <span className="ml-2.5 font-normal text-ink-4">{note}</span>
      </span>
      <span role="cell">{cards}</span>
      <span role="cell">{time}</span>
      <span role="cell">{score ?? ""}</span>
    </div>
  )
}

function Line({
  deck,
  cards,
  time,
  score,
  next = false,
}: {
  deck: DeckResult["deck"]
  cards: string
  time: string
  score?: string
  next?: boolean
}) {
  return (
    <div role="row"
      className={cn(
        COLUMNS,
        "h-[42px] border-t border-line-soft text-[13.5px] [&>span:not(:first-child)]:text-right [&>span]:tabular-nums",
        next && "bg-accent/13 font-semibold",
      )}
    >
      <span role="cell" className="flex min-w-0 items-center gap-2.5">
        <DeckMark deck={deck} size={26} className="rounded-full" />
        <span className="truncate">{deck.name}</span>
      </span>
      <span role="cell" className={next ? "text-due" : "text-ink-2"}>{cards}</span>
      <span role="cell" className="text-ink-3">{time}</span>
      <span role="cell">{score ?? ""}</span>
    </div>
  )
}

function Summary({ label, cards, time, score }: { label: ReactNode; cards: string; time: string; score?: string }) {
  return (
    <div role="row"
      className={cn(
        COLUMNS,
        "h-[42px] border-t border-line-soft text-[13.5px] text-ink-3 [&>span:not(:first-child)]:text-right [&>span]:tabular-nums",
      )}
    >
      <span role="cell" className="pl-9">{label}</span>
      <span role="cell">{cards}</span>
      <span role="cell">{time}</span>
      <span role="cell">{score ?? ""}</span>
    </div>
  )
}
