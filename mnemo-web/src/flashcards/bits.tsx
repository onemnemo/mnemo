import type { ReactNode } from "react"

import type { CardDto, CardScheduleDto } from "@/api/types"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

export type CardStateKind = "new" | "learning" | "review" | "suspended"

export function cardStateKind(card: CardDto, schedule: CardScheduleDto): CardStateKind {
  if (card.state === "suspended") return "suspended"
  if (schedule.fsrsState === "new") return "new"
  if (schedule.fsrsState === "review") return "review"
  return "learning"
}

const STATE_STYLE: Record<CardStateKind, { dot: string; text: string; key: string }> = {
  new: { dot: "bg-state-new", text: "text-ink-2", key: "CardStateNew" },
  learning: { dot: "bg-state-learn", text: "text-ink-2", key: "CardStateLearning" },
  review: { dot: "bg-ink-3/50", text: "text-ink-2", key: "CardStateReview" },
  suspended: { dot: "bg-transparent shadow-[0_0_0_1px_var(--ink-3)]", text: "text-ink-3", key: "CardStateSuspended" },
}

export function StateTag({ state }: { state: CardStateKind }) {
  const t = useT()
  const style = STATE_STYLE[state]
  return (
    <span className={cn("flex items-center gap-1.5 text-[12.5px]", style.text)}>
      <span className={cn("size-[6px] shrink-0 rounded-full", style.dot)} />
      {t("Flashcards", style.key)}
    </span>
  )
}

export interface WorkCounts {
  new: number
  learning: number
  due: number
}

const COUNT_TONE = {
  new: { text: "text-state-new", key: "ColNew" },
  learning: { text: "text-state-learn", key: "ColLearn" },
  due: { text: "text-state-due", key: "ColDue" },
} as const

export type CountKind = keyof typeof COUNT_TONE

export function Count({ value, kind }: { value: number; kind: CountKind }) {
  const t = useT()
  const tone = COUNT_TONE[kind]
  return (
    <span
      title={`${value} ${t("Flashcards", tone.key)}`}
      className={cn("text-[13px] font-medium tabular-nums", value > 0 ? tone.text : "text-ink-3/45")}
    >
      {value}
    </span>
  )
}

export function Counts({ counts, className }: { counts: WorkCounts; className?: string }) {
  return (
    <span className={cn("flex items-center gap-4", className)}>
      <span className="w-7 text-right">
        <Count value={counts.new} kind="new" />
      </span>
      <span className="w-7 text-right">
        <Count value={counts.learning} kind="learning" />
      </span>
      <span className="w-7 text-right">
        <Count value={counts.due} kind="due" />
      </span>
    </span>
  )
}

export function MixBar({ counts, className }: { counts: WorkCounts; className?: string }) {
  const total = counts.new + counts.learning + counts.due
  if (total === 0) return null

  const segments = [
    { value: counts.due, fill: "bg-state-due" },
    { value: counts.learning, fill: "bg-state-learn" },
    { value: counts.new, fill: "bg-state-new" },
  ]
  return (
    <span className={cn("flex h-1.5 overflow-hidden rounded-full bg-canvas-sunken", className)}>
      {segments.map((segment) =>
        segment.value > 0 ? (
          <span key={segment.fill} className={segment.fill} style={{ width: `${(segment.value / total) * 100}%` }} />
        ) : null,
      )}
    </span>
  )
}

// Matches the desktop threshold.
const RETENTION_WARN = 85

// A small sample would read as 100%.
export const RETENTION_MIN_SAMPLE = 20

export function retentionReading(percent: number, sampleSize: number): number | null {
  return sampleSize >= RETENTION_MIN_SAMPLE ? percent : null
}

const BAR_VARIANTS = {
  row: { track: "h-1.5 w-14", fill: "bg-ink-3" },
  header: { track: "h-[5px] w-16", fill: "bg-ink-2" },
} as const

export function Retention({
  percent,
  variant = "row",
  label,
}: {
  percent: number | null
  variant?: keyof typeof BAR_VARIANTS
  label?: ReactNode
}) {
  const t = useT()
  if (percent === null)
    return (
      <span className="text-[12.5px] text-ink-3/60" title={t("Flashcards", "RetentionPending", { 0: RETENTION_MIN_SAMPLE })}>
        -
      </span>
    )

  const value = Math.min(100, Math.max(0, percent))
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className={cn("overflow-hidden rounded-full bg-canvas-sunken", BAR_VARIANTS[variant].track)}>
        <span
          className={cn("block h-full rounded-full", value < RETENTION_WARN ? "bg-state-learn" : BAR_VARIANTS[variant].fill)}
          style={{ width: `${value}%` }}
        />
      </span>
      {label ?? <span className="w-8 tabular-nums text-[12.5px] text-ink-2">{value}%</span>}
    </span>
  )
}
