import { navigate } from "@/app/router"
import { useT } from "@/i18n/useT"
import { openDeckInPeek } from "@/peek/store"
import { dialog } from "@/stores/dialog"
import { useUndoDelete } from "@/trash/undo"
import type { DeckSummaryDto } from "@/api/types"

import { useDeleteDeck, useUpdateDeck } from "../../api"
import { useReviewSettings } from "../../presets/store"
import { useTransfer } from "../../transfer/store"
import { deckMenuItems, type DeckMenuEntry } from "./deck-row-menu-items"

export function useDeckMenuEntries(deck: DeckSummaryDto, upToDate: boolean): readonly DeckMenuEntry[] {
  const t = useT()
  const undo = useUndoDelete()
  const updateDeck = useUpdateDeck()
  const deleteDeck = useDeleteDeck()
  const fc = (key: string) => t("Flashcards", key)

  const rename = async () => {
    const value = await dialog.prompt({
      title: fc("RenameDeck"),
      defaultValue: deck.name,
      placeholder: fc("DeckNamePlaceholder"),
      confirmLabel: t("Common", "Save"),
      cancelLabel: t("Common", "Cancel"),
    })
    const name = value?.trim()
    if (!name || name === deck.name) return
    // The update replaces the whole deck. Every field is sent back including the icon.
    await updateDeck.mutateAsync({
      id: deck.id,
      name,
      description: deck.description,
      tags: deck.tags,
      icon: deck.icon,
    })
  }

  const remove = async () => {
    undo(await deleteDeck.mutateAsync(deck.id))
  }

  return deckMenuItems({
    deck,
    upToDate,
    t,
    on: {
      open: () => navigate("flashcard-deck", deck.id),
      peek: () => openDeckInPeek(deck.id),
      review: () => navigate("flashcard-session", deck.id, "review", "due"),
      cramDue: () => navigate("flashcard-session", deck.id, "cram", "due"),
      cramAll: () => navigate("flashcard-session", deck.id, "cram", "all"),
      test: () => navigate("flashcard-test", deck.id),
      rename: () => void rename(),
      reviewSettings: () => useReviewSettings.getState().open(deck.id, deck.name),
      export: () =>
        useTransfer.getState().open({
          direction: "export",
          scope: { label: deck.name, deckIds: [deck.id] },
        }),
      remove: () => void remove(),
    },
  })
}
