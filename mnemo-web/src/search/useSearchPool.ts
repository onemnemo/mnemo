import { useMemo } from "react"

import { useDecksQuery } from "@/flashcards/api"
import { useT } from "@/i18n/useT"
import { useLibraryData } from "@/library/api"
import { useMindmapListQuery } from "@/mindmap/api"
import { navIcon } from "@/nav/icons"
import { useNavCategories } from "@/nav/store"
import { useNotesQuery } from "@/notes/api"
import { entityHit, stamp } from "./entity"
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
        ...entityHit("note", note.id, note.title),
        context: contextOf(note.folderId),
        emoji: note.emoji,
        tags: note.tags,
        touchedAt: stamp(note.modifiedAt),
      })
    }

    for (const deck of decks.data ?? []) {
      hits.push({
        ...entityHit("deck", deck.id, deck.name),
        context: contextOf(deck.folderId),
        touchedAt: stamp(deck.lastStudied),
        tags: deck.tags,
        keywords: [deck.description ?? "", ...deck.tags].join(" "),
      })
    }

    const mapFolder = new Map(library.items.filter((item) => item.kind === "map").map((item) => [item.id, item.folderId]))
    for (const map of maps.data ?? []) {
      const folderId = mapFolder.get(map.id) ?? null
      hits.push({
        ...entityHit("map", map.id, map.title),
        context: contextOf(folderId),
        touchedAt: stamp(map.modifiedAt),
      })
    }

    return { hits: hits.map(foldHit), hasDecks: (decks.data?.length ?? 0) > 0 }
  }, [categories, notes.data, decks.data, maps.data, library.folders, library.items, t])
}
