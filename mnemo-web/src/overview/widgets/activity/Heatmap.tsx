import { useLayoutEffect, useRef, useState } from "react"

import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { ActivityDay } from "../../data/useDailyActivity"
import { GAP, ROW_HEIGHT } from "../../layout/metrics"
import { LEVELS, levelFor, toWeeks } from "./levels"

// Width is measured because aspect-square resolves to zero in this flex column.
export function Heatmap({ days, rowSpan }: { days: readonly ActivityDay[]; rowSpan: number }) {
  const t = useT()
  const host = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const element = host.current
    if (element === null) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    // Measured before subscribing because the first observer callback arrives a frame late.
    setWidth(element.getBoundingClientRect().width)
    return () => observer.disconnect()
  }, [])

  const weeks = toWeeks(days)
  const peak = days.reduce((max, day) => Math.max(max, day.reviews), 0)

  const budget = rowSpan * ROW_HEIGHT + (rowSpan - 1) * GAP - 28 - (26 + (rowSpan >= 2 ? 30 : 0))
  const cell = Math.max(5, Math.min(14, Math.floor((budget - 2 * 6) / 7)))

  const fits = Math.max(1, Math.floor((width + 2) / (cell + 2)))
  const shown = Math.min(weeks.length, fits)
  const pitch = shown > 1 ? Math.max(2, Math.min(5, (width - shown * cell) / (shown - 1))) : 2

  return (
    <div
      ref={host}
      // Reversed so columns pack from the right. The fade marks the clipped oldest weeks.
      className="flex w-full flex-row-reverse justify-start overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_28px)]"
      style={{ gap: pitch }}
    >
      {weeks
        .slice(weeks.length - shown)
        .reverse()
        .map((week, weekIndex) => (
          <div key={weekIndex} className="flex shrink-0 flex-col" style={{ gap: pitch }}>
            {week.map((day, dayIndex) => (
              <span
                key={dayIndex}
                title={day ? tPlural(t, "WidgetActivity", { one: "ReviewsOnDayOne", many: "ReviewsOnDayMany" }, day.reviews, { 1: day.day }) : undefined}
                className={cn(cell >= 10 ? "rounded-[3px]" : "rounded-[2px]", day ? LEVELS[levelFor(day.reviews, peak)] : "bg-transparent")}
                style={{ width: cell, height: cell }}
              />
            ))}
          </div>
        ))}
    </div>
  )
}
