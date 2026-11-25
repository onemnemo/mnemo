import { navigate } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { useCommandRunner } from "@/components/shell/palette/useCommandRunner"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { openImport } from "@/library/transfer"

import { Body, Head, ItemRow, Legend, MixBar, Stat, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"
import { estimateMinutes, useToday } from "./useToday"

const NS = "WidgetToday"

/** What the box says while the library holds no card at all, with the two ways to make some. */
function NoCards({ wide, title }: { wide: boolean; title: string }) {
  const t = useT()
  const { run } = useCommandRunner()
  const newDeck = (
    <Button size={wide ? "md" : "sm"} icon={<AppIcon name="plus" size={14} strokeWidth={1.9} />} onClick={() => run("new-deck")}>
      {t("Library", "NewDeck")}
    </Button>
  )

  if (!wide) {
    return (
      <Body>
        <Head title={title} icon="calendar-clock" />
        <p className="text-[17px] font-bold leading-[1.15] tracking-[-0.01em] text-ink">{t(NS, "NoCards")}</p>
        <div className="mt-auto">{newDeck}</div>
      </Body>
    )
  }
  return (
    <Body className="justify-center px-5 py-[18px]">
      <div className="flex items-center gap-[18px]">
        <AppIcon name="graduation-cap" size={22} strokeWidth={1.7} className="shrink-0 text-ink-3" />
        <p className="min-w-0 flex-1 truncate text-[22px] font-bold leading-[1.1] tracking-[-0.02em] text-ink">{t(NS, "NoCards")}</p>
        {newDeck}
        <Button variant="quiet" icon={<AppIcon name="download" size={14} strokeWidth={1.8} />} onClick={() => openImport("decks")}>
          {t("Sidebar", "Import")}
        </Button>
      </div>
    </Body>
  )
}

/**
 * Today's queue.
 *
 * Wide tiles are the strip: the count, the mix and the legend on the left, the button on the right.
 * A one-column tile stacks the same facts under a heading. A tall tile adds the deck breakdown
 * underneath either way, so the extra height carries something rather than empty space.
 */
export function TodayWidget({ instance, manifest, renderColumns }: WidgetProps) {
  const t = useT()
  const title = useWidgetTitle(manifest)
  const today = useToday()

  const wide = renderColumns >= 2
  const tall = instance.size.rows >= 2
  const total = today.counts.new + today.counts.learning + today.counts.due

  if (today.state !== "ready") {
    return (
      <Body>
        <Head title={title} icon="calendar-clock" />
        {today.state === "loading" ? <WidgetLoading rows={2} /> : <WidgetError onRetry={today.retry} />}
      </Body>
    )
  }

  if (today.cards === 0) return <NoCards wide={wide} title={title} />

  if (total === 0) {
    if (!wide) {
      return (
        <Body>
          <Head title={title} icon="calendar-clock" />
          <div className="mt-auto">
            <p className="flex items-center gap-2 text-[17px] font-bold leading-[1.15] tracking-[-0.01em] text-ink">
              <AppIcon name="target" size={18} strokeWidth={1.8} className="shrink-0 text-tone-green" />
              {t(NS, "DoneForToday")}
            </p>
            <p className="mt-1.5 text-[12.5px] text-ink-3">{t(NS, "CaughtUp")}</p>
          </div>
        </Body>
      )
    }
    return (
      <Body className="justify-center px-5 py-[18px]">
        <p className="flex items-center gap-3 text-[26px] font-bold leading-[1.1] tracking-[-0.02em] text-ink">
          <AppIcon name="target" size={26} strokeWidth={1.8} className="shrink-0 text-tone-green" />
          {t(NS, "DoneForToday")}
        </p>
        <p className="mt-2 text-[13.5px] text-ink-3">{t(NS, "CaughtUp")}</p>
      </Body>
    )
  }

  const legend = [
    { label: t(NS, "CountNew", { 0: today.counts.new }), dot: "bg-state-new" },
    { label: t(NS, "CountLearning", { 0: today.counts.learning }), dot: "bg-state-learn" },
    { label: t(NS, "CountReview", { 0: today.counts.due }), dot: "bg-state-due" },
  ]
  const minutes = t(NS, "AboutMinutes", { 0: estimateMinutes(total) })

  const decks = tall && (
    <div className="mt-4 min-h-0 flex-1 overflow-hidden border-t border-line-soft pt-3">
      <Head title={t(NS, "WhereTheWorkIs")} className="mb-1.5" />
      {today.decks.map((deck) => (
        <ItemRow
          key={deck.id}
          glyph={deck.icon ?? <AppIcon name="square-stack" size={15} strokeWidth={1.6} />}
          title={deck.name}
          meta={String(deck.waiting)}
          href={`#/flashcard-deck/${deck.id}`}
        />
      ))}
    </div>
  )

  if (wide) {
    return (
      <Body className="px-5 py-[18px]">
        <div className={tall ? "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-7" : "my-auto grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-7"}>
          <div className="min-w-0">
            <Stat value={total} unit={t(NS, "CardsDueToday")} scale={34 / 28} />
            <MixBar counts={today.counts} className="mb-2.5 mt-3" />
            <Legend items={legend}>{minutes}</Legend>
          </div>
          <Button className="h-9 px-4" onClick={() => navigate("flashcards")}>
            {t(NS, "Study")}
          </Button>
        </div>
        {decks}
      </Body>
    )
  }

  return (
    <Body>
      <Head title={title} icon="calendar-clock" />
      <Stat value={total} unit={t(NS, "Due")} />
      <MixBar counts={today.counts} className="mt-3" />
      {tall && <Legend items={legend} className="mt-2.5" />}
      <div className={tall ? "mt-3" : "mt-auto"}>
        <Button size="sm" className="w-full" onClick={() => navigate("flashcards")}>
          {t(NS, "Study")}
        </Button>
      </div>
      {decks}
    </Body>
  )
}
