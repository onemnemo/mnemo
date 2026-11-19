import { AppIcon } from "@/components/icon/AppIcon"
import { useDecksQuery } from "@/flashcards/api"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import { settingString } from "../../config/encode"
import { Body, Empty, Foot, Head, Legend, MixBar, Stat, useWidgetTitle } from "../../parts"
import type { WidgetProps } from "../registry"
import { WidgetError, WidgetLoading } from "../states"

const NS = "WidgetDeck"

/**
 * One deck, its queue and a way in.
 *
 * The configured deck is looked up in the library list rather than fetched by id, so a tile
 * pointed at a deleted deck is a lookup that misses instead of a 404 dressed up as a broken
 * widget. An unset or missing deck falls back to the first in the library, which is what makes a
 * freshly added tile show something rather than an instruction to go and configure it.
 *
 * The whole tile is the link. A tall tile adds the legend and the size of the deck.
 */
export function DeckSpotlightWidget({ instance, manifest, renderColumns }: WidgetProps) {
  const t = useT()
  const title = useWidgetTitle(manifest)
  const decks = useDecksQuery()

  const configured = settingString(manifest, instance.settings, "deck")
  const deckList = decks.data ?? []
  const deck = deckList.find((candidate) => candidate.id === configured) ?? deckList[0]

  if (decks.isPending || decks.isError || deck === undefined) {
    return (
      <Body>
        <Head title={title} icon="square-stack" />
        {decks.isPending ? (
          <WidgetLoading rows={2} />
        ) : decks.isError ? (
          <WidgetError onRetry={() => void decks.refetch()} />
        ) : (
          <Empty>{t(NS, "NoDecks")}</Empty>
        )}
      </Body>
    )
  }

  const counts = deck.dueCounts
  const waiting = counts.new + counts.learning + counts.due
  const tall = instance.size.rows >= 2

  return (
    <Body href={`#/flashcard-deck/${deck.id}`} title={deck.name}>
      <Head title={title} icon="square-stack" />
      <div className="flex shrink-0 items-center gap-2 text-ink">
        <span className="text-[16px] leading-none">
          {deck.icon ?? <AppIcon name="square-stack" size={17} strokeWidth={1.6} className="text-ink-3" />}
        </span>
        <span className="min-w-0 truncate text-[17px] font-[650] leading-snug">{deck.name}</span>
      </div>

      {waiting > 0 ? (
        <div className="mt-auto">
          <Stat value={waiting} unit={renderColumns >= 2 ? t(NS, "CardsWaiting") : t(NS, "Due")} />
          <MixBar counts={counts} className="mt-2.5" />
          {(renderColumns >= 2 || tall) && (
            <Legend
              className="mt-2.5"
              items={[
                { label: t(NS, "CountNew", { 0: counts.new }), dot: "bg-state-new" },
                { label: t(NS, "CountLearning", { 0: counts.learning }), dot: "bg-state-learn" },
                { label: t(NS, "CountReview", { 0: counts.due }), dot: "bg-state-due" },
              ]}
            />
          )}
          {tall && (
            <Foot className="mt-3">
              {tPlural(t, NS, { one: "TotalCardsOne", many: "TotalCardsMany" }, deck.totalCards)}
            </Foot>
          )}
        </div>
      ) : (
        <Empty ok>{tPlural(t, NS, { one: "CaughtUpOne", many: "CaughtUpMany" }, deck.totalCards)}</Empty>
      )}
    </Body>
  )
}
