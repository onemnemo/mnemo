import { tPlural } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { HISTORY_DAYS, useDailyActivity } from "../../data/useDailyActivity"
import { Body, Head, Stat, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import { summarizeStreak } from "./streak"

const NS = "WidgetStreak"

/** Narrow weekday initial for a UTC day key, in the reader's own language. */
function weekdayInitial(dayKey: string, locale: string): string {
  return new Date(`${dayKey}T00:00:00Z`).toLocaleDateString(locale, { weekday: "narrow", timeZone: "UTC" })
}

/**
 * The streak, with the last days beside it as dots.
 *
 * Both the run and the dots are derived from the same day series the heatmap reads rather than
 * from the lifetime totals record, which only moves when a session is written: a stored streak
 * counter has no way to notice a day nobody studied, so it keeps reporting the run that was true
 * the last time the user practised.
 *
 * One column shows the week under the number. Two columns put the week beside it with weekday
 * initials, and four columns show a fortnight.
 */
export function StreakWidget({ manifest, renderColumns }: WidgetProps) {
  const t = useT()
  const locale = useI18nStore((state) => state.language)
  const title = useWidgetTitle(manifest)
  const activity = useDailyActivity(HISTORY_DAYS)

  if (activity.state !== "ready") {
    return (
      <Body>
        <Head title={title} icon="flame" />
        {activity.state === "loading" ? <WidgetLoading rows={2} /> : <WidgetError onRetry={activity.retry} />}
      </Body>
    )
  }

  if (!activity.days.some((day) => day.reviews > 0)) {
    return (
      <Body>
        <Head title={title} icon="flame" />
        <Stat faint value={0} scale={renderColumns >= 2 ? 34 / 28 : 1} />
      </Body>
    )
  }
  const streak = summarizeStreak(activity.days)
  const wide = renderColumns >= 2
  const recent = activity.days.slice(renderColumns >= 4 ? -14 : -7)

  const dots = (
    <div className={cn("flex shrink-0 items-end", wide ? "gap-2" : "gap-1.5")}>
      {recent.map((day, index) => (
        <div key={day.day} className="flex flex-col items-center gap-1.5">
          <span
            title={tPlural(t, NS, { one: "ReviewsOnDayOne", many: "ReviewsOnDayMany" }, day.reviews, { 1: day.day })}
            className={cn(
              "rounded-full",
              wide ? "size-[10px]" : "size-[9px]",
              day.reviews > 0 ? "bg-tone-amber" : "bg-frame-active",
              // Today is the only one that needs an outline: it is the day still open to change.
              index === recent.length - 1 && "ring-2 ring-ink-3/30 ring-offset-1 ring-offset-frame",
            )}
          />
          {wide && <span className="text-[11px] leading-none text-ink-3">{weekdayInitial(day.day, locale)}</span>}
        </div>
      ))}
    </div>
  )

  if (!wide) {
    return (
      <Body>
        <Head title={title} icon="flame" />
        <Stat value={streak.current} unit={t(NS, "Days")} />
        <div className="mt-auto">{dots}</div>
      </Body>
    )
  }

  return (
    <Body>
      <Head title={title} icon="flame" />
      <div className="flex flex-1 items-center gap-5">
        <div className="shrink-0">
          <Stat value={streak.current} unit={t(NS, "Days")} scale={34 / 28} />
          {/* Only worth saying when it is something to beat. "Best 21" under a current streak of
              21 is a fact about nothing. */}
          {streak.best > streak.current && (
            <p className="mt-1.5 text-[12.5px] text-ink-3">{t(NS, "BestFormat", { 0: streak.best })}</p>
          )}
        </div>
        <div className="ml-auto">{dots}</div>
      </div>
    </Body>
  )
}
