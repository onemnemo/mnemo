import { pluralKey } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { HISTORY_DAYS, useDailyActivity } from "../../data/useDailyActivity"
import { Body, Head, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import { Heatmap } from "./Heatmap"
import { LEVELS } from "./levels"

const NS = "WidgetActivity"

/** A year of study days, one square each. A four wide tile has room for all of them. */
export function ActivityWidget({ instance, manifest }: WidgetProps) {
  const t = useT()
  const locale = useI18nStore((state) => state.language)
  const title = useWidgetTitle(manifest)
  const activity = useDailyActivity(HISTORY_DAYS)

  const rowSpan = instance.size.rows
  const total = activity.days.reduce((sum, day) => sum + day.reviews, 0)

  return (
    <Body>
      <Head
        title={title}
        icon="calendar-days"
        right={
          activity.state === "ready"
            ? t(NS, pluralKey({ one: "ReviewsTotalOne", many: "ReviewsTotalMany" }, total), { count: total.toLocaleString(locale) })
            : undefined
        }
      />

      {activity.state === "loading" ? (
        <WidgetLoading rows={3} />
      ) : activity.state === "error" ? (
        <WidgetError onRetry={activity.retry} />
      ) : (
        <>
          {/* On a tall tile the squares sit in the middle of the room rather than hugging the head. */}
          <div className={cn("flex min-h-0 flex-col", rowSpan >= 2 ? "flex-1 justify-center" : "mt-auto")}>
            <Heatmap days={activity.days} rowSpan={rowSpan} />
          </div>
          {rowSpan >= 2 && (
            <div className="flex shrink-0 items-center gap-1.5 pt-3 text-[11px] text-ink-3">
              {t(NS, "Less")}
              {LEVELS.map((level, index) => (
                <span key={index} className={cn("size-[10px] rounded-[3px]", level)} />
              ))}
              {t(NS, "More")}
            </div>
          )}
        </>
      )}
    </Body>
  )
}
