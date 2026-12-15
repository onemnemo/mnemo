import { useCallback, useMemo } from "react"

import type { WidgetInstanceDto } from "@/api/types"
import { useDatabasePlaces } from "@/databases/places"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { formatSmart } from "@/lib/relative-date"
import { useNoteFoldersQuery, useNotesQuery } from "@/notes/api"

import { settingInt, settingString } from "../../config/encode"
import type { WidgetManifest } from "../manifest"
import { buildRecentNoteRows, type RecentNoteRow } from "./rows"

export interface RecentNotesData {
  state: "loading" | "error" | "empty" | "ready"
  rows: RecentNoteRow[]
  retry: () => void
}

// Reuses the notes module queries so the two agree.
export function useRecentNotes(instance: WidgetInstanceDto, manifest: WidgetManifest): RecentNotesData {
  const t = useT()
  const language = useI18nStore((state) => state.language)

  const notes = useNotesQuery()
  const folders = useNoteFoldersQuery()

  const days = settingInt(manifest, instance.settings, "days_to_show")
  const limit = settingInt(manifest, instance.settings, "limit")
  const sortBy = settingString(manifest, instance.settings, "sort_by")

  const refetchNotes = notes.refetch
  const refetchFolders = folders.refetch
  const retry = useCallback(() => {
    void refetchNotes()
    void refetchFolders()
  }, [refetchNotes, refetchFolders])

  const noteList = notes.data
  const folderList = folders.data
  const places = useDatabasePlaces(noteList)

  const rows = useMemo(
    () =>
      noteList === undefined
        ? []
        : buildRecentNoteRows(noteList, folderList ?? [], {
            days,
            limit,
            places,
            sortBy,
            // Read once per rebuild. Every row in a render uses the same instant.
            now: Date.now(),
            formatDate: (timestamp, now) => formatSmart(timestamp, now, t, language),
            untitled: t("RecentNotes", "Untitled"),
          }),
    [noteList, folderList, places, days, limit, sortBy, t, language],
  )

  const state = notes.isError || folders.isError
    ? "error"
    : notes.isPending || folders.isPending
      ? "loading"
      : rows.length === 0
        ? "empty"
        : "ready"

  return { state, rows, retry }
}
