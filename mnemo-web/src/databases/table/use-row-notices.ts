/**
 * Keeps a database's cached rows in step with the notes they are. A row's title, icon and times are
 * its note's, so a note notice reads that one row again and writes it into the cached list; a row
 * whose note went to the trash leaves the list. The window's own writes arrive as notices too.
 * Database-wide changes and reconnects are invalidated by the library sync, not here.
 */

import { useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useEffect, useRef } from "react"

import { ApiError } from "@/api/client"
import { EventType, type NoteChangedEventData } from "@/events/types"
import { onAppEvent } from "@/events/subscribers"

import { databaseRowKey, databaseRowQueryOptions, databaseRowsKey, type DatabaseRow } from "../api"
import { writeRowToCaches } from "../rows-cache"

async function refreshRow(client: QueryClient, databaseId: string, noteId: string): Promise<void> {
  const keys = { rows: databaseRowsKey(databaseId), row: databaseRowKey(databaseId, noteId) }
  try {
    const fresh = await client.fetchQuery({ ...databaseRowQueryOptions(databaseId, noteId), staleTime: 0, retry: false })
    writeRowToCaches(client, databaseId, fresh, keys, "cells")
  } catch (error) {
    // The host answers 404 for a row whose note is in the trash.
    if (!(error instanceof ApiError) || error.status !== 404) return
    const known = client.getQueryData<DatabaseRow[]>(keys.rows)?.find((row) => row.noteId === noteId)
    if (known) writeRowToCaches(client, databaseId, { ...known, held: true }, keys, "cells")
  }
}

export function useRowNotices(databaseId: string, rows: readonly DatabaseRow[] | undefined): void {
  const client = useQueryClient()
  const shown = useRef<ReadonlySet<string>>(new Set())

  useEffect(() => {
    shown.current = new Set(rows?.map((row) => row.noteId))
  }, [rows])

  useEffect(() => {
    let live = true
    const running = new Set<string>()
    const again = new Set<string>()

    // A notice that arrives while the row is being read asks for one more read when this one lands.
    const refresh = async (noteId: string): Promise<void> => {
      if (running.has(noteId)) {
        again.add(noteId)
        return
      }
      running.add(noteId)
      try {
        await refreshRow(client, databaseId, noteId)
      } finally {
        running.delete(noteId)
        if (live && again.delete(noteId)) void refresh(noteId)
      }
    }

    const offNote = onAppEvent(EventType.NoteChanged, (event) => {
      const { noteId } = event.data as NoteChangedEventData
      if (shown.current.has(noteId)) void refresh(noteId)
    })
    return () => {
      live = false
      offNote()
    }
  }, [client, databaseId])
}
