import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { Body, Empty, Head, Spark, Stat, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import type { ScoreTrend } from "./tests"
import { useFlashcardTests } from "./useFlashcardTests"

const NS = "FlashcardTests"

/** U+25B2 and U+25BC. The arrow carries the direction on its own, so the colour is not the only cue. */
const ARROWS: Record<ScoreTrend, string> = { up: "▲", down: "▼", none: "" }

function deltaClass(trend: ScoreTrend): string {
  if (trend === "up") return "text-tone-green"
  return trend === "down" ? "text-danger" : "text-ink-3"
}

/**
 * The most recently tested deck's score, its movement, and its best.
 *
 * The score leads, as it does on Retention, with the movement and the best under it. A wide tile
 * draws the recent scores beside it, and a tall one gives that line the room and a bigger number.
 */
export function FlashcardTestsWidget({ instance, manifest, renderColumns }: WidgetProps) {
  const t = useT()
  const title = useWidgetTitle(manifest)
  const tests = useFlashcardTests()

  const wide = renderColumns >= 2
  const tall = instance.size.rows >= 2

  if (tests.state !== "ready") {
    return (
      <Body>
        <Head title={title} icon="check-check" />
        {tests.state === "loading" ? (
          <WidgetLoading rows={3} />
        ) : tests.state === "error" ? (
          <WidgetError onRetry={tests.retry} />
        ) : (
          <Empty>{t(NS, "EmptyState")}</Empty>
        )}
      </Body>
    )
  }

  return (
    <Body>
      <Head title={title} icon="check-check" right={<span className="truncate">{tests.deckName}</span>} />

      <div className="flex min-h-0 flex-1 gap-6">
        <div className="flex min-w-0 shrink-0 flex-col">
          <Stat value={`${tests.latestPercent}%`} scale={tall ? 1.6 : 1} />
          <p className={cn("mt-1.5 text-[13px] tabular-nums", deltaClass(tests.trend))}>
            {/* An em dash when there is no earlier attempt to compare against. A "0%" there would
                claim the score held steady, which is not what a first attempt did. */}
            {tests.trend === "none" ? "—" : `${ARROWS[tests.trend]} ${tests.deltaPercent}%`}
          </p>
          <p className="mt-auto text-[12.5px] text-ink-3">{t(NS, "BestScoreFormat", { 0: tests.bestPercent })}</p>
        </div>

        {wide && tests.scores.length > 1 && (
          <div className="min-h-0 min-w-0 flex-1 py-1 text-ink-3">
            <Spark values={tests.scores} />
          </div>
        )}
      </div>
    </Body>
  )
}
