import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { Body, Foot, Head, Stat, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import { formatCount, formatDuration } from "./format"
import { useUsageSummary } from "./useUsageSummary"

const NS = "UsageSummary"

interface UsageRow {
  id: string
  label: string
  value: string
}

function Rows({ rows, className }: { rows: UsageRow[]; className?: string }) {
  return (
    <div className={cn("flex flex-col", className)}>
      {rows.map((row) => (
        <div key={row.id} className="flex items-baseline gap-3 text-[13.5px]">
          <span className="min-w-0 flex-1 truncate text-ink-3">{row.label}</span>
          <span className="shrink-0 tabular-nums font-medium text-ink">{row.value}</span>
        </div>
      ))}
    </div>
  )
}

/**
 * One headline and five counters: launches, notes created and three per-area timers.
 *
 * One column is the six as a list. Two columns lead with the headline as a number, with the other
 * five beside it, or under it when the tile is tall. Only the headline is a number: it is the row
 * the widget is configured around.
 */
export function UsageSummaryWidget({ instance, manifest, renderColumns }: WidgetProps) {
  const t = useT()
  const title = useWidgetTitle(manifest)
  const locale = useI18nStore((state) => state.language)
  const usage = useUsageSummary(instance, manifest)

  if (usage.state !== "ready") {
    return (
      <Body>
        <Head title={title} icon="layers" />
        {usage.state === "loading" ? <WidgetLoading rows={6} /> : <WidgetError onRetry={usage.retry} />}
      </Body>
    )
  }

  // Only the four period-scoped labels carry the day count. Saying "lifetime launches, last 7
  // days" would describe a number that is neither.
  const scoped = (key: string) => t(NS, "LabelWithPeriod", { 0: t(NS, key), 1: usage.periodDays })
  const duration = (seconds: number) => formatDuration(seconds, t)

  const headline: UsageRow = {
    id: "metric",
    label: scoped(usage.reviewMetric ? "CardsReviewedMetric" : "TimeSpentMetric"),
    value: usage.reviewMetric
      ? formatCount(usage.cardsReviewed, locale)
      : duration(usage.practiceSeconds + usage.notesEditorSeconds + usage.flashcardsSeconds),
  }
  const others: UsageRow[] = [
    { id: "launches", label: t(NS, "Launches"), value: formatCount(usage.launches, locale) },
    { id: "notes", label: t(NS, "NotesCreated"), value: formatCount(usage.notesCreated, locale) },
    { id: "practice", label: scoped("Practice"), value: duration(usage.practiceSeconds) },
    { id: "editor", label: scoped("NotesEditor"), value: duration(usage.notesEditorSeconds) },
    { id: "flashcards", label: scoped("FlashcardsArea"), value: duration(usage.flashcardsSeconds) },
  ]

  if (renderColumns < 2) {
    return (
      <Body>
        <Head title={title} icon="layers" />
        <Rows rows={[headline, ...others]} className="flex-1 justify-between" />
      </Body>
    )
  }

  const tall = instance.size.rows >= 2

  return (
    <Body>
      <Head title={title} icon="layers" />
      <div className={cn("flex min-h-0 flex-1", tall ? "flex-col gap-6" : "gap-8")}>
        <div className={cn("flex min-w-0 flex-col", !tall && "w-2/5 shrink-0")}>
          <Stat value={headline.value} scale={tall ? 1.6 : 34 / 28} />
          <Foot className={tall ? "mt-1.5" : undefined}>{headline.label}</Foot>
        </div>
        <Rows rows={others} className={cn("min-w-0", tall ? "flex-1 justify-between" : "flex-1 justify-center gap-1.5")} />
      </div>
    </Body>
  )
}
