import { OpenInNewTabItem } from "@/components/shell/sidebar/OpenInNewTabItem"
import { useDecksQuery } from "@/flashcards/api"

import { DeckMenuEntries } from "./DeckMenuEntries"
import { routeOfItem } from "./selection"
import type { LibraryItem } from "./types"

/** Mounted only while the menu is open, so a closed row costs no deck query. */
export function DeckMenu({ item }: { item: LibraryItem }) {
  const decks = useDecksQuery()
  const deck = decks.data?.find((candidate) => candidate.id === item.id)
  return deck ? (
    <>
      <OpenInNewTabItem route={routeOfItem("deck", item.id).join("/")} />
      <DeckMenuEntries deck={deck} />
    </>
  ) : null
}
