import { useCallback, useMemo } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { useDatabasePlaces } from "@/databases/places"
import { useDecksQuery } from "@/flashcards/api"
import { useT } from "@/i18n/useT"
import { useNotesQuery } from "@/notes/api"

import { statRecordsKey, useStatRecords } from "../../api"
import { buildRecentRows, type RecentRow } from "./rows"

const NS = "flashcards"
const DECK_SUMMARY = "deck.summary"

// Decks beyond this ceiling lose the quietest ones.
export const RECORD_CEILING = 64

export interface RecentData {
  state: "loading" | "error" | "empty" | "ready"
  rows: RecentRow[]
  retry: () => void
}

export function useRecent(limit: number): RecentData {
  const t = useT()
  const notes = useNotesQuery()
  const decks = useDecksQuery()
  const records = useStatRecords(NS, DECK_SUMMARY, RECORD_CEILING, true)

  const client = useQueryClient()
  const refetchNotes = notes.refetch
  const refetchDecks = decks.refetch
  const retry = useCallback(() => {
    void refetchNotes()
    void refetchDecks()
    void client.invalidateQueries({ queryKey: statRecordsKey(NS, DECK_SUMMARY, RECORD_CEILING, true) })
  }, [client, refetchNotes, refetchDecks])

  const noteList = notes.data
  const deckList = decks.data
  const recordList = records.data
  const places = useDatabasePlaces(noteList)

  const rows = useMemo(
    () =>
      noteList === undefined || deckList === undefined || recordList === undefined
        ? []
        : buildRecentRows(noteList, recordList, deckList, { limit, places, untitled: t("WidgetRecent", "Untitled") }),
    [noteList, deckList, recordList, places, limit, t],
  )

  const state = notes.isError || decks.isError || records.isError
    ? "error"
    : notes.isPending || decks.isPending || records.isPending
      ? "loading"
      : rows.length === 0
        ? "empty"
        : "ready"

  return { state, rows, retry }
}
