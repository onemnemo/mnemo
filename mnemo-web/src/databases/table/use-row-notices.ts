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

import { databaseKey, databaseRowKey, databaseRowQueryOptions, databaseRowsKey, type DatabaseRow } from "../api"
import { writeRowToCaches } from "../rows-cache"

async function refreshRow(client: QueryClient, databaseId: string, noteId: string): Promise<void> {
  const keys = { rows: databaseRowsKey(databaseId), row: databaseRowKey(databaseId, noteId) }
  try {
    const fresh = await client.fetchQuery({ ...databaseRowQueryOptions(databaseId, noteId), staleTime: 0, retry: false })
    writeRowToCaches(client, databaseId, fresh, keys, "cells")
  } catch (error) {
    // The host answers 404 for a row whose note is in the trash.
    if (!(error instanceof ApiError) || error.status !== 404) return
    const known = client.getQueryData<DatabaseRow[]>(keys.rows)?.find((row) => row.noteId === noteId) ?? client.getQueryData<DatabaseRow>(keys.row)
    if (known) writeRowToCaches(client, databaseId, { ...known, held: true }, keys, "cells")
  }
}

/** More notices than this in a row, with no pause between them, read the rows list instead of one row each. */
export const NOTICE_BURST = 20
/** A pause this long ends a run of notices. */
export const NOTICE_QUIET_MS = 200
/** How often the list is read during a run that goes on. */
export const NOTICE_LIST_MS = 3000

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

    // Notices of one frame are read together. A long run, as from trashing many rows, would read and sort
    // the list again for each of them and slow the writes down, so it reads the whole list now and then.
    const waiting = new Set<string>()
    let frame: number | undefined
    let run = 0
    let quiet: number | undefined
    let listTimer: number | undefined
    const flush = () => {
      frame = undefined
      const noteIds = [...waiting]
      waiting.clear()
      if (!live) return
      // Frames stop while the window is minimised, so many can be waiting.
      if (noteIds.length > NOTICE_BURST) readList()
      else for (const noteId of noteIds) void refresh(noteId)
    }
    const readList = () => {
      window.clearTimeout(listTimer)
      listTimer = undefined
      void client.invalidateQueries({ queryKey: databaseRowsKey(databaseId), exact: true })
      void client.invalidateQueries({ queryKey: [...databaseKey(databaseId), "row"] })
    }
    const endRun = () => {
      run = 0
      if (listTimer !== undefined) readList()
    }

    const offNote = onAppEvent(EventType.NoteChanged, (event) => {
      const { noteId } = event.data as NoteChangedEventData
      if (!shown.current.has(noteId)) return
      run += 1
      window.clearTimeout(quiet)
      quiet = window.setTimeout(endRun, NOTICE_QUIET_MS)
      if (run > NOTICE_BURST) {
        waiting.clear()
        listTimer ??= window.setTimeout(readList, NOTICE_LIST_MS)
        return
      }
      waiting.add(noteId)
      frame ??= requestAnimationFrame(flush)
    })
    return () => {
      live = false
      offNote()
      if (frame !== undefined) cancelAnimationFrame(frame)
      window.clearTimeout(quiet)
      window.clearTimeout(listTimer)
    }
  }, [client, databaseId])
}
