import { useEffect } from "react"

import type { CardViewDto } from "@/api/types"
import { PointPopover } from "@/components/ui/point-popover"
import type { DeckOption } from "@/flashcards/editor/deck-options"

import { DeckPickerContent } from "./DeckPickerContent"

export interface MoveChoice {
  cardId: string
  /** The card's own deck, left out of the list. */
  deckId: string
  at: { x: number; y: number }
}

/** The deck picker a card row's Move to opens, placed where its context menu was opened. */
export function CardMovePicker({
  choosing,
  cards,
  options,
  label,
  onClose,
  onMove,
}: {
  choosing: MoveChoice | null
  /** The cards on the page, to close the picker when a refetch removes its card. */
  cards: readonly CardViewDto[] | undefined
  options: DeckOption[]
  label: string
  onClose: () => void
  onMove: (cardId: string, targetDeckId: string) => void
}) {
  useEffect(() => {
    if (choosing && cards && !cards.some((item) => item.card.id === choosing.cardId)) onClose()
  }, [choosing, cards, onClose])

  return (
    <PointPopover at={choosing?.at ?? null} onClose={onClose}>
      {choosing ? (
        <DeckPickerContent
          options={options.filter((option) => option.id !== choosing.deckId)}
          label={label}
          onPick={(targetDeckId) => {
            onMove(choosing.cardId, targetDeckId)
            onClose()
          }}
        />
      ) : null}
    </PointPopover>
  )
}
