import type { DeckSummaryDto } from "@/api/types"
import { renderDeckContextMenu } from "@/flashcards/library/components/DeckRowContextMenu"
import { useDeckMenuEntries } from "@/flashcards/library/components/useDeckMenuEntries"

/** The deck's verbs, bound once the deck is known because the hook needs it. */
export function DeckMenuEntries({ deck }: { deck: DeckSummaryDto }) {
  const entries = useDeckMenuEntries(deck, deck.dueCounts.total === 0)
  return <>{renderDeckContextMenu(entries)}</>
}
