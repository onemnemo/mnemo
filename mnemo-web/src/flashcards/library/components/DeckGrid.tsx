import type { DeckSummaryDto, ForecastDayDto } from "@/api/types"
import { openDeckInPeek } from "@/peek/store"

import { useDeckForecastsQuery } from "../../api"
import { DeckTileWeek } from "./DeckTileWeek"

/** The decks as flat tiles, wherever they live. */
export function DeckGrid({
  decks,
  folderNames,
  onOpenDeck,
}: {
  decks: DeckSummaryDto[]
  /** Folder id to name, for the one line of context a tile has room for. */
  folderNames: ReadonlyMap<string, string>
  onOpenDeck: (id: string) => void
}) {
  const forecasts = useDeckForecastsQuery(7)
  const byDeck = new Map<string, ForecastDayDto[]>((forecasts.data ?? []).map((f) => [f.deckId, f.days]))

  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5">
      {decks.map((deck) => (
        <DeckTileWeek
          key={deck.id}
          deck={deck}
          folderName={deck.folderId === null ? null : (folderNames.get(deck.folderId) ?? null)}
          forecast={byDeck.get(deck.id)}
          onOpen={(peek) => (peek ? openDeckInPeek(deck.id) : onOpenDeck(deck.id))}
        />
      ))}
    </div>
  )
}
