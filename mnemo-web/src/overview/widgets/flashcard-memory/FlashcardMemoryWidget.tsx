import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"

import { Body, Empty, Foot, Head, Spark, Stat, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import { RETENTION_DAYS, useFlashcardMemory } from "./useFlashcardMemory"

const NS = "WidgetRetention"

/**
 * How much of what gets reviewed is actually recalled, across the library.
 *
 * The number leads, with the window it covers underneath. The recent trend sits beside it, or
 * under it on a one-column tile, as a quiet line: a percentage with no direction is a number
 * nobody can act on. A tall tile gives the line room and names the deck it follows.
 */
export function FlashcardMemoryWidget({ instance, manifest, renderColumns }: WidgetProps) {
  const t = useT()
  const title = useWidgetTitle(manifest)
  const memory = useFlashcardMemory()

  if (memory.state !== "ready") {
    return (
      <Body>
        <Head title={title} icon="target" />
        {memory.state === "loading" ? (
          <WidgetLoading rows={2} />
        ) : memory.state === "error" ? (
          <WidgetError onRetry={memory.retry} />
        ) : (
          <Empty>{t(NS, "EmptyState")}</Empty>
        )}
      </Body>
    )
  }

  const windowLabel = t(NS, "WindowDays", { 0: RETENTION_DAYS })
  const percent = `${memory.retentionPercent}%`

  if (renderColumns < 2) {
    return (
      <Body>
        <Head title={title} icon="target" />
        <Stat value={percent} />
        <div className="my-2.5 min-h-0 flex-1 text-ink-3">
          <Spark values={memory.trend} />
        </div>
        <Foot>{windowLabel}</Foot>
      </Body>
    )
  }

  const tall = instance.size.rows >= 2
  const rising = memory.trendDelta >= 0

  return (
    <Body>
      <Head title={title} icon="target" />
      <div className="flex min-h-0 flex-1 items-stretch gap-7">
        <div className="flex shrink-0 flex-col">
          <Stat value={percent} scale={tall ? 1.6 : 34 / 28} />
          <Foot className="pt-3">{windowLabel}</Foot>
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-end">
          {tall && memory.trendDeckName !== "" && (
            <p className="mb-2 truncate text-[12.5px] text-ink-3">{memory.trendDeckName}</p>
          )}
          <div className="min-h-[28px] flex-1 text-ink-3">
            <Spark values={memory.trend} />
          </div>
          <p className="mt-2.5 flex items-center gap-1.5 text-[12.5px] text-ink-3">
            <AppIcon name={rising ? "trending-up" : "trending-down"} size={14} strokeWidth={1.9} className="shrink-0" />
            <span className="truncate">
              {t(NS, "TrendFormat", {
                0: `${rising ? "+" : ""}${memory.trendDelta.toFixed(1)}`,
                1: memory.trendDays,
              })}
            </span>
          </p>
        </div>
      </div>
    </Body>
  )
}
