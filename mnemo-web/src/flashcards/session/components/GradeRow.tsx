import type { ReactNode } from "react"

import type { ReviewGrade, StudyIntervalsDto } from "@/api/types"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { REVIEW_GRADES } from "../grades"

const TONES: Record<ReviewGrade, "again" | "good" | "plain"> = { again: "again", hard: "plain", good: "good", easy: "plain" }

export function GradeRow({
  intervals,
  disabled,
  onGrade,
}: {
  intervals: StudyIntervalsDto | null
  disabled: boolean
  onGrade: (grade: ReviewGrade) => void
}): ReactNode {
  const t = useT()

  return (
    <div className="grid w-full grid-cols-4 gap-2">
      {REVIEW_GRADES.map(({ grade, key }) => {
        const tone = TONES[grade]
        const good = tone === "good"
        return (
          <button
            key={grade}
            type="button"
            disabled={disabled}
            onClick={() => onGrade(grade)}
            className={cn(
              "flex h-11 cursor-pointer flex-col items-center justify-center rounded-xl transition-colors",
              "disabled:pointer-events-none disabled:opacity-50",
              tone === "again" && "text-danger shadow-[0_0_0_1px_var(--danger)] hover:bg-danger-wash",
              good && "bg-canvas-sunken text-ink shadow-[0_0_0_1px_var(--ink-3)] hover:bg-frame-hover",
              tone === "plain" && "text-ink shadow-[0_0_0_1px_var(--line)] hover:bg-frame-hover",
            )}
          >
            <span className={cn("text-[13px]", good ? "font-semibold" : "font-medium")}>{t("Flashcards", key)}</span>
            <span className={cn("text-[11px] tabular-nums", good ? "text-ink-2" : "text-ink-3")}>
              {intervals?.[grade] ?? ""}
            </span>
          </button>
        )
      })}
    </div>
  )
}
