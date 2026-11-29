import { useCallback } from "react"

import { type PickerGroup, SearchPickerContent } from "@/components/ui/search-picker"
import { type DeckOption, groupDeckOptions } from "@/flashcards/editor/deck-options"
import { DeckMark } from "@/flashcards/library/components/DeckMark"
import { useT } from "@/i18n/useT"

/** Picks a deck: a search over the decks grouped by folder, each with its icon. */
export function DeckPickerContent({
  options,
  label,
  currentId,
  onPick,
  side,
  align,
}: {
  options: DeckOption[]
  label: string
  currentId?: string | null
  onPick: (deckId: string) => void
  side?: "top" | "bottom"
  align?: "start" | "center" | "end"
}) {
  const t = useT()
  const groups = useCallback(
    (query: string): PickerGroup[] =>
      groupDeckOptions(options, query).map((group) => ({
        key: group.parent,
        heading: group.parent || undefined,
        items: group.options.map((option) => ({
          id: option.id,
          label: option.name,
          icon: <DeckMark icon={option.icon} size={22} className="rounded-md" />,
        })),
      })),
    [options],
  )

  return (
    <SearchPickerContent
      groups={groups}
      label={label}
      placeholder={t("Flashcards", "SearchDecks")}
      emptyLabel={t("Flashcards", "NoResultsTitle")}
      currentId={currentId}
      onPick={onPick}
      side={side}
      align={align}
    />
  )
}
