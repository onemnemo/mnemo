import type { ReactNode } from "react"

import type { ReviewGrade } from "@/api/types"
import { useT } from "@/i18n/useT"

import { firstTryPercent, minutesOf, type GradeTally, type Totals } from "../../run"
import { minutesUnit } from "./format"
import { Figure } from "./parts"

const GRADE_FILL: Record<ReviewGrade, string> = {
  again: "bg-danger",
  hard: "bg-ink-4",
  good: "bg-ink-3",
  easy: "bg-ink",
}
const GRADE_ORDER: ReviewGrade[] = ["again", "hard", "good", "easy"]
const GRADE_KEY: Record<ReviewGrade, string> = {
  again: "GradeAgain",
  hard: "GradeHard",
  good: "GradeGood",
  easy: "GradeEasy",
}

/** How the deck just studied went: its name and figures, then the split of the answers. */
export function AnswerCard({
  mark,
  caption,
  title,
  totals,
}: {
  mark: ReactNode
  caption?: string
  title: string
  totals: Totals
}) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const percent = firstTryPercent(totals.firstTry, totals.cards)

  return (
    <section className="rounded-xl border border-line p-4">
      <div className="flex items-center gap-3.5">
        {mark}
        <div className="min-w-0 flex-1">
          {caption ? <div className="text-[12.5px] font-medium text-ink-3">{caption}</div> : null}
          <div className="truncate text-[17px] font-semibold tracking-[-0.012em] text-ink">{title}</div>
        </div>
        <div className="flex shrink-0 gap-6">
          <Figure value={String(totals.cards)} label={fc("BetweenCards")} />
          <Figure value={String(minutesOf(totals.seconds))} unit={minutesUnit(fc)} label={fc("BetweenTime")} />
          <Figure value={String(percent)} unit="%" label={fc("BetweenFirstTry")} />
        </div>
      </div>
      <div className="mt-4 mb-2 flex items-baseline gap-2 text-[12.5px] font-medium text-ink-3">
        {fc("BetweenAnswers")}
        <b className="font-semibold tabular-nums text-ink">{GRADE_ORDER.reduce((sum, g) => sum + totals.grades[g], 0)}</b>
      </div>
      <AnswerBar grades={totals.grades} fc={fc} />
    </section>
  )
}

function AnswerBar({ grades, fc }: { grades: GradeTally; fc: (key: string) => string }) {
  return (
    <>
      <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-[3px]">
        {GRADE_ORDER.filter((g) => grades[g] > 0).map((g) => (
          <i key={g} style={{ flex: grades[g] }} className={`block h-full ${GRADE_FILL[g]}`} />
        ))}
      </div>
      <div className="mt-3 grid grid-cols-4 gap-3">
        {GRADE_ORDER.map((g) => (
          <div key={g} className={grades[g] === 0 ? "opacity-50" : undefined}>
            <div className="flex items-center gap-[7px] text-[12.5px] text-ink-3">
              <i className={`inline-block size-2 rounded-[2px] ${GRADE_FILL[g]}`} />
              {fc(GRADE_KEY[g])}
            </div>
            <div className="mt-0.5 text-[17px] font-semibold tabular-nums text-ink">{grades[g]}</div>
          </div>
        ))}
      </div>
    </>
  )
}
