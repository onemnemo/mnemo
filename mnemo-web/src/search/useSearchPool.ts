import { useMemo } from "react"

import { useDecksQuery } from "@/flashcards/api"
import { useT } from "@/i18n/useT"
import { useLibraryData } from "@/library/api"
import { useMindmapListQuery } from "@/mindmap/api"
import { navIcon } from "@/nav/icons"
import { useNavCategories } from "@/nav/store"
import { useNotesQuery } from "@/notes/api"
import { foldHit } from "./score"
import type { Hit } from "./types"

export interface SearchPool {
  hits: Hit[]
  hasDecks: boolean
}

// Mounted only while the palette is open, so opening search pays for the lists and starting the app does not.
export function useSearchPool(): SearchPool {
  const t = useT()
  const categories = useNavCategories()
  const notes = useNotesQuery()
  const decks = useDecksQuery()
  const maps = useMindmapListQuery()
  const library = useLibraryData()

  return useMemo(() => {
    const hits: Hit[] = []
    const folderName = new Map(library.folders.map((folder) => [folder.id, folder.name]))
    // No module-name fallback: context is scored, so every note in "Notes" would match "note".
    const contextOf = (folderId: string | null | undefined) => (folderId && folderName.get(folderId)) || undefined

    for (const category of categories) {
      for (const item of category.items) {
        if (!item.visible) continue
        hits.push({
          id: `route:${item.route}`,
          kind: "route",
          entityId: item.route,
          title: t(item.namespace, item.labelKey),
          icon: navIcon(item),
          href: `#/${item.route}`,
        })
      }
    }

    for (const note of notes.data ?? []) {
      hits.push({
        id: `note:${note.id}`,
        kind: "note",
        entityId: note.id,
        title: note.title,
        context: contextOf(note.folderId),
        icon: "common/file-text",
        emoji: note.emoji,
        tags: note.tags,
        href: `#/notes/${note.id}`,
        touchedAt: Date.parse(note.modifiedAt) || undefined,
      })
    }

    for (const deck of decks.data ?? []) {
      hits.push({
        id: `deck:${deck.id}`,
        kind: "deck",
        entityId: deck.id,
        title: deck.name,
        context: contextOf(deck.folderId),
        icon: "square-stack",
        href: `#/flashcard-deck/${deck.id}`,
        touchedAt: deck.lastStudied ? Date.parse(deck.lastStudied) || undefined : undefined,
        tags: deck.tags,
        keywords: [deck.description ?? "", ...deck.tags].join(" "),
      })
    }

    const mapFolder = new Map(library.items.filter((item) => item.kind === "map").map((item) => [item.id, item.folderId]))
    for (const map of maps.data ?? []) {
      const folderId = mapFolder.get(map.id) ?? null
      hits.push({
        id: `map:${map.id}`,
        kind: "map",
        entityId: map.id,
        title: map.title,
        context: contextOf(folderId),
        icon: "network",
        href: `#/mindmap/${map.id}`,
        touchedAt: map.modifiedAt ? Date.parse(map.modifiedAt) || undefined : undefined,
      })
    }

    return { hits: hits.map(foldHit), hasDecks: (decks.data?.length ?? 0) > 0 }
  }, [categories, notes.data, decks.data, maps.data, library.folders, library.items, t])
}
