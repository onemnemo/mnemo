import { frontPreview } from "@/flashcards/deck/cards"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { Body, Empty, Head, ItemRow, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import { leechRowCount } from "./layout"
import { useLeeches } from "./useLeeches"

const NS = "WidgetLeeches"

/** The cards that keep getting failed, worst first. Rows open the deck the card lives in. */
export function LeechesWidget({ instance, manifest, renderColumns }: WidgetProps) {
  const t = useT()
  const title = useWidgetTitle(manifest)
  const leeches = useLeeches()

  const tall = instance.size.rows >= 2
  const split = !tall && renderColumns >= 4
  const rows = leeches.rows.slice(0, split ? 8 : leechRowCount(instance.size.rows))

  return (
    <Body>
      <Head title={title} icon="triangle-alert" right={leeches.state === "ready" ? leeches.total : undefined} />

      {leeches.state === "loading" ? (
        <WidgetLoading rows={tall ? 5 : 3} />
      ) : leeches.state === "error" ? (
        <WidgetError onRetry={leeches.retry} />
      ) : leeches.state === "empty" ? (
        <Empty ok>{t(NS, "EmptyState")}</Empty>
      ) : (
        <div className={cn("min-h-0 flex-1 overflow-hidden", split ? "grid grid-flow-col grid-rows-4 gap-x-8" : "flex flex-col")}>
          {rows.map((row) => (
            <ItemRow
              key={row.cardId}
              title={frontPreview(row.front)}
              meta={t(NS, "LapseCountFormat", { 0: row.lapses })}
              href={`#/flashcard-deck/${row.deckId}`}
            />
          ))}
        </div>
      )}
    </Body>
  )
}
