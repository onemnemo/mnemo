import { useMemo } from "react"

import type { NoteSummaryDto } from "@/api/types"
import { useDatabasePlaces } from "@/databases/places"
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
  /** Notes the Host may find that belong to a database nobody can open. */
  hidden: ReadonlySet<string>
}

// Mounted only while the palette is open so starting the app does not load these lists.
export function useSearchPool(): SearchPool {
  const t = useT()
  const categories = useNavCategories()
  const notes = useNotesQuery()
  const decks = useDecksQuery()
  const maps = useMindmapListQuery()
  const library = useLibraryData()
  const places = useDatabasePlaces(notes.data, true)

  return useMemo(() => {
    const hits: Hit[] = []
    const folderName = new Map(library.folders.map((folder) => [folder.id, folder.name]))
    // No module name fallback because context is scored and would match every note.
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

    const hidden = new Set<string>()
    const hosts = new Map<string, NoteSummaryDto>()
    const hostIds = new Set(places.list.map((place) => place.hostNoteId))
    for (const note of notes.data ?? []) {
      if (places.hides(note)) {
        hidden.add(note.id)
        continue
      }
      if (hostIds.has(note.id)) hosts.set(note.id, note)
      hits.push({
        ...entityHit("note", note.id, note.title),
        ...(note.pageDatabaseId ? { icon: "notes/database" as const } : {}),
        // A row is in its database's folder, and naming that folder for every row would bury other matches.
        context: note.databaseId ? undefined : contextOf(note.folderId),
        place: places.nameFor(note),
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

    for (const place of places.list) {
      const host = hosts.get(place.hostNoteId)
      if (!place.live || !host) continue
      hits.push({
        ...entityHit("database", place.id, place.title),
        context: place.page ? contextOf(host.folderId) : undefined,
        place: place.page ? undefined : host.title,
        emoji: place.page ? host.emoji : undefined,
        touchedAt: stamp(place.updatedAt),
        href: entityHit("note", host.id, "").href,
        pageNoteId: place.page ? host.id : undefined,
      })
    }

    return { hits: hits.map(foldHit), hasDecks: (decks.data?.length ?? 0) > 0, hidden }
  }, [categories, places, notes.data, decks.data, maps.data, library.folders, library.items, t])
}
