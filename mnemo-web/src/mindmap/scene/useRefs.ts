
import { useMemo, useRef } from "react"

import { useDecksQuery } from "@/flashcards/api"
import { useT } from "@/i18n/useT"
import { useNotesQuery } from "@/notes/api"

import type { MindmapDocument } from "../model/document"
import { refKey, type RefInfo } from "./content"

export function useMindmapRefs(document: MindmapDocument | undefined): ReadonlyMap<string, RefInfo> {
  const t = useT()

  // Recomputed on every document change so the fetch turns off when the last such node goes.
  let wantsNotes = false
  let wantsDecks = false
  for (const element of document?.elements ?? []) {
    if (element.content.$type === "note") {
      wantsNotes = true
    } else if (element.content.$type === "flashcard") {
      wantsDecks = true
    }
  }

  const notes = useNotesQuery(wantsNotes)
  const decks = useDecksQuery(wantsDecks)

  const noteRows = notes.data
  const deckRows = decks.data

  const resolved = useMemo(() => {
    const map = new Map<string, RefInfo>()
    if (!document) {
      return map
    }

    const byNote = new Map(noteRows?.map((note) => [note.id, note]))
    const byDeck = new Map(deckRows?.map((deck) => [deck.id, deck]))

    for (const element of document.elements ?? []) {
      const key = refKey(element.content)
      if (!key || map.has(key)) {
        continue
      }

      if (element.content.$type === "note") {
        if (!noteRows) {
          continue
        }
        const note = byNote.get((element.content as { noteId: string }).noteId)
        // An untitled note exists. A blank label would look the same as a missing note.
        map.set(
          key,
          note
            ? { label: note.title.trim() || t("Mindmap", "RefUntitled") }
            : { label: t("Mindmap", "RefMissing"), missing: true },
        )
        continue
      }

      if (!deckRows) {
        continue
      }
      const deck = byDeck.get((element.content as { deckId: string }).deckId)
      map.set(
        key,
        deck
          ? {
              label: deck.name,
              // Shown only when something is due so a 0 due chip does not sit on every deck node.
              badge:
                deck.dueCounts.total > 0
                  ? t("Mindmap", "DueBadge", { 0: deck.dueCounts.total })
                  : undefined,
            }
          : { label: t("Mindmap", "RefMissing"), missing: true },
      )
    }

    return map
  }, [document, noteRows, deckRows, t])

  // A refetch returns new rows even when no label changed. Keeping the old map avoids a reprojection.
  const stable = useRef(resolved)
  if (stable.current !== resolved && !sameRefs(stable.current, resolved)) {
    stable.current = resolved
  }
  return stable.current
}

export function sameRefs(a: ReadonlyMap<string, RefInfo>, b: ReadonlyMap<string, RefInfo>): boolean {
  if (a.size !== b.size) {
    return false
  }
  for (const [key, left] of a) {
    const right = b.get(key)
    if (!right || left.label !== right.label || left.badge !== right.badge || !left.missing !== !right.missing) {
      return false
    }
  }
  return true
}
