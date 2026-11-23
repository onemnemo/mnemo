import type { ReactNode } from "react"

import type { ReviewGrade } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { formatDayHeading } from "@/lib/relative-date"

import { firstTryPercent, minutesFor, minutesOf, type GradeTally, type Totals } from "../../run"
import { minutesUnit, useLanguage } from "./format"
import { DeckMark, type BetweenProps } from "./parts"

const GRADE_FILL: Record<ReviewGrade, string> = {
  again: "bg-danger",
  hard: "bg-ink-4",
  good: "bg-ink-3",
  easy: "bg-ink-2",
}
const GRADE_ORDER: ReviewGrade[] = ["again", "hard", "good", "easy"]
const GRADE_KEY: Record<ReviewGrade, string> = {
  again: "GradeAgain",
  hard: "GradeHard",
  good: "GradeGood",
  easy: "GradeEasy",
}

/** The deck just finished as figures, then the deck that comes next, or the day's totals and tomorrow. */
export function BetweenScorecard({ model, folderNames, tomorrow }: BetweenProps) {
  const t = useT()
  const language = useLanguage()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const unit = minutesUnit(fc)

  const { last, finished, next, totals, results, deckCount } = model
  const shown: Totals = last ? totals : (finished ?? totals)
  const pace = shown.cards > 0 ? Math.max(1, Math.round(shown.seconds / shown.cards)) : 0
  const percent = firstTryPercent(shown.firstTry, shown.cards)
  const position = results.length + 1

  return (
    <div className="flex w-full flex-col">
      <div className="flex items-center gap-3.5">
        {last ? (
          <span className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-canvas-sunken">
            <AppIcon name="graduation-cap" size={20} className="text-ink-2" />
          </span>
        ) : (
          <DeckMark deck={finished?.deck ?? null} size={44} />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-[12.5px] font-medium text-ink-3">
            {last
              ? tPlural(t, "Flashcards", { one: "BetweenDecksDoneOne", many: "BetweenDecksDoneMany" }, deckCount, {
                  0: results.length,
                })
              : fc("BetweenFinished")}
          </div>
          <div className="truncate text-[20px] font-semibold tracking-[-0.012em] text-ink">
            {last ? fc("BetweenAllDueDone") : (finished?.deck.name ?? "")}
          </div>
        </div>
      </div>

      <div className="mt-[22px] grid grid-cols-3 gap-3">
        <Tile icon="layers" label={fc("BetweenCards")} value={String(shown.cards)} caption={fc("BetweenReviewed")} />
        <Tile
          icon="clock"
          label={fc("BetweenTime")}
          value={String(minutesOf(shown.seconds))}
          unit={unit}
          caption={
            last
              ? tPlural(t, "Flashcards", { one: "BetweenAcrossOne", many: "BetweenAcrossMany" }, results.length)
              : fc("BetweenPaceFormat", { 0: pace })
          }
        />
        <Tile
          icon="target"
          label={fc("BetweenFirstTry")}
          value={String(percent)}
          unit="%"
          caption={fc("BetweenFirstTryOfFormat", { 0: shown.firstTry, 1: shown.cards })}
        />
      </div>

      <div className="mt-3 rounded-xl p-4 shadow-[0_0_0_1px_var(--line-soft)]">
        <div className="mb-1.5 flex items-center gap-[7px] text-[13px] text-ink-3">
          <AppIcon name="rows-3" size={15} />
          {fc("BetweenAnswers")}
        </div>
        <AnswerBar grades={shown.grades} fc={fc} />
      </div>

      <div className="mt-[34px] flex items-baseline">
        <span className="text-[13.5px] font-semibold text-ink">
          {last ? fc("BetweenTomorrow") : fc("BetweenUpNext")}
        </span>
        <span className="ml-auto text-[13px] text-ink-3">
          {last
            ? formatDayHeading(tomorrowDate(), language)
            : fc("BetweenDeckOfFormat", { 0: position, 1: deckCount })}
        </span>
      </div>

      {last ? (
        <Row
          mark={
            <span className="grid size-[52px] shrink-0 place-items-center rounded-[10px] bg-canvas-sunken">
              <AppIcon name="calendar-days" size={22} className="text-ink-2" />
            </span>
          }
          title={
            tomorrow === null
              ? ""
              : tomorrow === 0
                ? fc("BetweenNothingTomorrow")
                : tPlural(t, "Flashcards", { one: "DeckCardCountOne", many: "DeckCardCountMany" }, tomorrow)
          }
        >
          {tomorrow ? (
            <Figure value={String(minutesFor(tomorrow, model.secondsPerCard))} unit={unit} label={fc("BetweenTimeLower")} />
          ) : null}
        </Row>
      ) : next ? (
        <Row
          mark={<DeckMark deck={next} size={52} />}
          title={next.name}
          sub={
            next.folderId && folderNames.get(next.folderId) ? (
              <span className="flex items-center gap-1.5">
                <AppIcon name="folder" size={13} />
                <span className="truncate">{folderNames.get(next.folderId)}</span>
              </span>
            ) : null
          }
        >
          <Figure value={String(next.due)} label={fc("BetweenDueLower")} tone="due" />
          <Figure
            value={String(minutesFor(next.due, model.secondsPerCard))}
            unit={unit}
            label={fc("BetweenTimeLower")}
          />
        </Row>
      ) : null}
    </div>
  )
}

function tomorrowDate(): Date {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  return date
}

function Tile({
  icon,
  label,
  value,
  unit,
  caption,
}: {
  icon: string
  label: string
  value: string
  unit?: string
  caption: string
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-xl px-4 py-3.5 shadow-[0_0_0_1px_var(--line-soft)]">
      <div className="flex items-center gap-[7px] text-[13px] text-ink-3">
        <AppIcon name={icon} size={15} />
        {label}
      </div>
      <div className="text-[26px] leading-[1.15] font-semibold tracking-[-0.02em] tabular-nums text-ink">
        {value}
        {unit ? <small className="ml-[5px] text-[14px] font-medium tracking-normal text-ink-3">{unit}</small> : null}
      </div>
      <div className="truncate text-[12.5px] text-ink-3">{caption}</div>
    </div>
  )
}

function AnswerBar({
  grades,
  fc,
}: {
  grades: GradeTally
  fc: (key: string) => string
}) {
  return (
    <>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded">
        {GRADE_ORDER.filter((g) => grades[g] > 0).map((g) => (
          <i key={g} style={{ flex: grades[g] }} className={`block h-full ${GRADE_FILL[g]}`} />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-[22px] gap-y-1 text-[13px] text-ink-3">
        {GRADE_ORDER.map((g) => (
          <span key={g} className="flex items-center">
            <i className={`mr-[7px] inline-block size-2 rounded-[2px] ${GRADE_FILL[g]}`} />
            {fc(GRADE_KEY[g])}
            <b className="ml-1.5 font-semibold tabular-nums text-ink">{grades[g]}</b>
          </span>
        ))}
      </div>
    </>
  )
}

function Row({
  mark,
  title,
  sub,
  children,
}: {
  mark: ReactNode
  title: string
  sub?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="mt-2.5 flex items-center gap-3.5 rounded-xl p-3 shadow-[0_0_0_1px_var(--line)]">
      {mark}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-semibold text-ink">{title}</div>
        {sub ? <div className="text-[12.5px] text-ink-3">{sub}</div> : null}
      </div>
      <div className="flex gap-7 pr-2 text-right leading-tight">{children}</div>
    </div>
  )
}

function Figure({
  value,
  unit,
  label,
  tone,
}: {
  value: string
  unit?: string
  label: string
  tone?: "due"
}) {
  return (
    <div>
      <div className={`text-[17px] font-semibold tabular-nums ${tone === "due" ? "text-due" : "text-ink"}`}>
        {value}
        {unit ? <span className="ml-[3px] text-[13px] font-medium">{unit}</span> : null}
      </div>
      <div className="text-[12px] text-ink-3">{label}</div>
    </div>
  )
}
