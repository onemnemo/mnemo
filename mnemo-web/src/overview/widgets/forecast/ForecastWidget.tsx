import { cn } from "@/lib/utils"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { useReviewForecastQuery } from "@/flashcards/api"

import { settingInt } from "../../config/encode"
import { Body, Head, Stat, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import { barFraction, chartScale } from "./scale"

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

/** The gap between columns shrinks as there are more of them. */
const barGap = (count: number): number => (count > 14 ? 3 : count > 7 ? 6 : 10)

/** A day with reviews keeps a bar this tall, and a day with none a thin stub, so the two never look alike. */
const MIN_BAR = 8
const EMPTY_STUB = 2

/**
 * The coming days as columns, today first and in ink.
 *
 * The rest of the columns stay quiet, so the chart reads as one bright day against a week of
 * smaller ones. One huge day does not set the scale, or it would flatten the rest to hairlines: it
 * fills the chart and the head and tooltip keep its true number. A tall tile adds the three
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
  const scale = chartScale(points.map((point) => point.due + point.new))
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
          <div className="flex min-h-0 flex-1 items-stretch justify-between pt-1" style={{ gap: barGap(points.length) }}>
            {points.map((point, index) => {
              const dayTotal = point.due + point.new
              return (
                <div key={point.day} className="flex min-w-0 max-w-16 flex-1 flex-col justify-end gap-1.5">
                  <div className="flex min-h-0 flex-1 items-end">
                    <div
                      title={`${columnLabel(point.day, locale, short)}: ${dayTotal}`}
                      className={cn("w-full rounded-[4px]", index === 0 && dayTotal > 0 ? "bg-ink" : "bg-frame-active")}
                      style={{ height: `${barFraction(dayTotal, scale) * 100}%`, minHeight: dayTotal > 0 ? MIN_BAR : EMPTY_STUB }}
                    />
                  </div>
                  <span className="h-3.5 truncate text-center text-[11px] leading-[14px] text-ink-3">
                    {index % labelEveryFor(days) === 0 ? columnLabel(point.day, locale, short) : ""}
                  </span>
                </div>
              )
            })}
          </div>
        </>
      )}
    </Body>
  )
}
