import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef } from "react"

import { navigate } from "@/app/router"
import { deckQueryOptions } from "@/flashcards/deck/api"
import { useT } from "@/i18n/useT"
import { useMindmap } from "@/mindmap/api"
import { useNotesQuery } from "@/notes/api"

import type { PeekPageHead } from "./renderers/NotePeek"
import { useDeckStudy } from "./renderers/deck-study"
import { closePeekForItem, usePeekStore, type PeekItem } from "./store"

export interface PeekSubject {
  readonly title: string
  /** True until the title is known, so no placeholder is shown or stored in its place. */
  readonly loading: boolean
  readonly subtitle?: string
  readonly emoji?: string
  /** The page head from the library list, when the note is in it. */
  readonly head?: PeekPageHead
  /** Absent for an item with no full surface of its own. */
  readonly openFull?: () => void
}

/** Promotes what the peek is showing to the canvas, and closes the peek. */
export function openFullFromPeek(key: string, ...params: readonly string[]): void {
  navigate(key, ...params)
  usePeekStore.getState().closePeek()
}

/** What the panel shows for the current item. A note that leaves the library list closes the peek. */
export function usePeekSubject(item: PeekItem | null): PeekSubject {
  const t = useT()
  // Read, not owned: a peek opened outside the notes workspace must not fetch the whole
  // corpus for one title. Whatever the tree has kept warm is enough, a rename or a delete
  // still invalidates it, and only a cold cache asks once.
  const notes = useNotesQuery(item?.kind === "note", { staleTime: Infinity })

  // The same query the map renderer reads, so the title costs no second fetch.
  const map = useMindmap(item?.kind === "map" ? item.id : null)
  const deckId = item?.kind === "deck" ? item.id : null
  const studying = useDeckStudy((s) => s.deckId !== null && s.deckId === deckId)
  const deck = useQuery({ ...deckQueryOptions(deckId ?? ""), enabled: deckId !== null })

  const noteId = item?.kind === "note" ? item.id : null
  const entry = noteId === null ? undefined : notes.data?.find((note) => note.id === noteId)
  const missed = noteId !== null && notes.isSuccess && entry === undefined

  // A miss against the list the peek opened on is asked about once before it counts: a note
  // created since that list was fetched is new rather than gone, and
  // nothing else would ever refresh a list the cache calls fresh. A miss against a list
  // refreshed since the peek opened is the answer itself, which is what the trash's own
  // invalidation produces, so it closes at once and costs no second fetch. The ask is flagged
  // because a replayed effect would otherwise ask twice.
  const seen = useRef<{ id: string; at: number; asked: boolean } | null>(null)
  const { dataUpdatedAt, refetch } = notes
  useEffect(() => {
    if (noteId === null) return
    if (seen.current?.id !== noteId) seen.current = { id: noteId, at: dataUpdatedAt, asked: false }
    if (!missed) return
    if (dataUpdatedAt > seen.current.at) {
      closePeekForItem("note", noteId)
      return
    }
    if (seen.current.asked) return
    seen.current.asked = true
    void refetch({ cancelRefetch: false })
  }, [missed, noteId, dataUpdatedAt, refetch])

  const promote =
    (key: string, ...params: readonly string[]) =>
    () =>
      openFullFromPeek(key, ...params)

  if (!item) return { title: "", loading: false }

  switch (item.kind) {
    case "note":
      return {
        title: entry === undefined ? "" : entry.title.trim() || t("Notes", "Untitled"),
        loading: entry === undefined && !notes.isSuccess,
        emoji: entry?.emoji ?? undefined,
        head: entry ? { title: entry.title.trim(), emoji: entry.emoji ?? null } : undefined,
        openFull: promote("notes", item.id),
      }
    case "map":
      return {
        title: map.data === undefined ? "" : map.data.title?.trim() || t("Mindmap", "UntitledMap"),
        loading: map.data === undefined,
        openFull: promote("mindmap", item.id),
      }
    case "deck":
      return {
        title: deck.data === undefined ? "" : deck.data.name.trim() || t("Notes", "Untitled"),
        loading: deck.data === undefined,
        emoji: deck.data?.icon ?? undefined,
        openFull: studying ? promote("flashcard-session", item.id, "review", "due") : promote("flashcard-deck", item.id),
      }
    case "card":
      return {
        title: t("Flashcards", "PeekCard"),
        loading: false,
        subtitle: item.deckName,
        openFull: promote("flashcard-deck", item.deckId),
      }
  }
}
