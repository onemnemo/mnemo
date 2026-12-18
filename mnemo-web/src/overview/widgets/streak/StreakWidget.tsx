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

function weekdayInitial(dayKey: string, locale: string): string {
  return new Date(`${dayKey}T00:00:00Z`).toLocaleDateString(locale, { weekday: "narrow", timeZone: "UTC" })
}

// The run and the dots come from the daily series. A day nobody studied breaks the streak.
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
              // Today gets the outline because it is still open to change.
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
        <Stat value={streak.current} unit={tPlural(t, NS, "Days", streak.current)} />
        <div className="mt-auto">{dots}</div>
      </Body>
    )
  }

  return (
    <Body>
      <Head title={title} icon="flame" />
      <div className="flex flex-1 items-center gap-5">
        <div className="shrink-0">
          <Stat value={streak.current} unit={tPlural(t, NS, "Days", streak.current)} scale={34 / 28} />
          {streak.best > streak.current && (
            <p className="mt-1.5 text-[12.5px] text-ink-3">{t(NS, "BestFormat", { 0: streak.best })}</p>
          )}
        </div>
        <div className="ml-auto">{dots}</div>
      </div>
    </Body>
  )
}
