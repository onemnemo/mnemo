import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef } from "react"

import { navigate } from "@/app/router"
import { databaseRowQueryOptions } from "@/databases/api"
import { deckQueryOptions } from "@/flashcards/deck/api"
import { useT } from "@/i18n/useT"
import { useMindmap } from "@/mindmap/api"
import { useNotesQuery } from "@/notes/api"
import { useNoteHeld } from "@/notes/edit/note-places"

import type { PeekPageHead } from "./renderers/NotePeek"
import { useDeckStudy } from "./renderers/deck-study"
import { closePeekForItem, usePeekStore, type PeekItem } from "./store"

export interface PeekSubject {
  readonly title: string
  // No placeholder is shown or stored while loading.
  readonly loading: boolean
  readonly emoji?: string
  readonly head?: PeekPageHead
  /** The database the note is a row of. */
  readonly databaseId?: string
  /** The note is the page of a database. */
  readonly isDatabase?: boolean
  readonly openFull?: () => void
}

export function openFullFromPeek(key: string, ...params: readonly string[]): void {
  navigate(key, ...params)
  usePeekStore.getState().closePeek()
}

// A note that leaves the library list closes the peek, unless it is being edited there.
export function usePeekSubject(item: PeekItem | null): PeekSubject {
  const t = useT()
  // Reads the shared list without owning it so a peek does not fetch the corpus for one title.
  const notes = useNotesQuery(item?.kind === "note", { staleTime: Infinity })

  // Shares the map renderer query so the title costs no second fetch.
  const map = useMindmap(item?.kind === "map" ? item.id : null)
  const deckId = item?.kind === "deck" ? item.id : null
  const studying = useDeckStudy((s) => s.deckId !== null && s.deckId === deckId)
  const deck = useQuery({ ...deckQueryOptions(deckId ?? ""), enabled: deckId !== null })

  const noteId = item?.kind === "note" ? item.id : null
  const listed = noteId === null ? undefined : notes.data?.find((note) => note.id === noteId)
  // An open editor closes the peek itself. A note trashed elsewhere can still hold text that is not saved yet.
  const editing = useNoteHeld("peek", noteId ?? "")
  const lastListed = useRef(listed)
  if (listed) lastListed.current = listed
  const entry = listed ?? (editing && lastListed.current?.id === noteId ? lastListed.current : undefined)
  // A row has its database before the list does, and its title as soon as it is typed.
  const databaseId = (item?.kind === "note" ? item.row?.databaseId : undefined) ?? entry?.databaseId ?? undefined
  const row = useQuery({ ...databaseRowQueryOptions(databaseId, noteId ?? undefined), enabled: false }).data
  const missed = noteId !== null && notes.isSuccess && entry === undefined && !editing

  // A miss is asked about once because the note may be new. The flag stops a replayed effect asking twice.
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
    case "note": {
      const known = row ?? entry
      return {
        title: known === undefined ? "" : known.title.trim() || t("Notes", "Untitled"),
        loading: known === undefined && !notes.isSuccess,
        emoji: known?.emoji ?? undefined,
        databaseId,
        isDatabase: Boolean(entry?.pageDatabaseId),
        head: entry ? { title: entry.title.trim(), emoji: entry.emoji ?? null } : undefined,
        openFull: promote("notes", item.id),
      }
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
        openFull: promote("flashcard-deck", item.deckId),
      }
  }
}
