import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { useReviewForecastQuery } from "@/flashcards/api"

import { settingInt } from "../../config/encode"
import { Bars, Body, Head, Stat, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"

const NS = "WidgetForecast"

/** A short window gets weekday initials; a long one gets day-of-month numbers. */
function columnLabel(dayKey: string, locale: string, short: boolean): string {
  const date = new Date(`${dayKey}T00:00:00Z`)
  return short
    ? date.toLocaleDateString(locale, { weekday: "narrow", timeZone: "UTC" })
    : String(date.getUTCDate())
}

/** One label every nth column: thirty labels is noise, seven is a week. */
function labelEveryFor(days: number): number {
  if (days <= 7) return 1
  return days <= 14 ? 2 : 5
}

/**
 * The coming days as stacked columns, today first and in ink.
 *
 * The rest of the columns stay quiet, so the chart reads as one bright day against a week of
 * smaller ones. New cards are a paler layer on top of the reviews. A tall tile adds the three
 * numbers the chart is hardest to read them from: today, tomorrow and the week.
 */
export function ForecastWidget({ instance, manifest }: WidgetProps) {
  const t = useT()
  const locale = useI18nStore((state) => state.language)
  const title = useWidgetTitle(manifest)

  const days = settingInt(manifest, instance.settings, "days")
  const forecast = useReviewForecastQuery(days)

  const points = forecast.data ?? []
  const sum = (from: number, to: number) => points.slice(from, to).reduce((total, point) => total + point.due + point.new, 0)
  const total = sum(0, points.length)
  const short = days <= 7
  const tall = instance.size.rows >= 2

  const summary = [
    { key: "SummaryToday", value: sum(0, 1) },
    { key: "SummaryTomorrow", value: sum(1, 2) },
    { key: "SummaryWeek", value: sum(0, 7) },
  ]

  return (
    <Body>
      <Head
        title={title}
        icon="calendar-clock"
        right={forecast.isSuccess ? t(NS, "TotalInWindow", { 0: total.toLocaleString(locale), 1: days }) : undefined}
      />

      {forecast.isPending ? (
        <WidgetLoading rows={3} />
      ) : forecast.isError ? (
        <WidgetError onRetry={() => void forecast.refetch()} />
      ) : (
        <>
          {tall && (
            <div className="mb-4 grid grid-cols-3 gap-4">
              {summary.map((item) => (
                <div key={item.key} className="min-w-0">
                  <Stat value={item.value.toLocaleString(locale)} />
                  <p className="mt-1 truncate text-[12.5px] text-ink-3">{t(NS, item.key)}</p>
                </div>
              ))}
            </div>
          )}
          <Bars
            className="pt-1"
            labelEvery={labelEveryFor(days)}
            bars={points.map((point, index) => ({
              key: point.day,
              label: columnLabel(point.day, locale, short),
              parts: [
                { value: point.due, className: index === 0 ? "bg-ink" : "bg-ink-3/45" },
                { value: point.new, className: index === 0 ? "bg-ink/40" : "bg-ink-3/20" },
              ],
            }))}
          />
        </>
      )}
    </Body>
  )
}
