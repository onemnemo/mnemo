import type { DeckSummaryDto, ForecastDayDto } from "@/api/types"
import { openDeckInPeek } from "@/peek/store"

import { useDeckForecastsQuery } from "../../api"
import { useTileLook, type TileLook } from "../tile-look"
import { DeckTileCover } from "./DeckTileCover"
import { DeckTileQuiet } from "./DeckTileQuiet"
import { DeckTileWeek } from "./DeckTileWeek"

/** Columns by look. */
const COLUMNS: Record<TileLook, string> = {
  cover: "grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5",
  week: "grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5",
  quiet: "grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3",
}

const TILES = { cover: DeckTileCover, week: DeckTileWeek, quiet: DeckTileQuiet }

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
  const look = useTileLook()
  const forecasts = useDeckForecastsQuery(7)
  const byDeck = new Map<string, ForecastDayDto[]>((forecasts.data ?? []).map((f) => [f.deckId, f.days]))
  const Tile = TILES[look]

  return (
    <div className={`grid ${COLUMNS[look]}`}>
      {decks.map((deck) => (
        <Tile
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
