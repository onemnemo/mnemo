import { useCallback } from "react"

import { useSetRowTitle } from "./api"
import { beginEntry } from "./history"
import { useHistoryApi } from "./use-history"

/** Renames a row and records it in history. `before` is the old title. If it is undefined, nothing is recorded. */
export function useRowTitle(databaseId: string): (noteId: string, before: string | undefined, title: string) => void {
  useHistoryApi()
  const setTitle = useSetRowTitle().mutateAsync
  return useCallback(
    (noteId, before, title) => {
      if (before === undefined) {
        void setTitle({ databaseId, noteId, title }).catch(() => undefined)
        return
      }
      if (before === title) return
      const recorder = beginEntry(databaseId, "Title")
      setTitle({ databaseId, noteId, title }).then(
        () => {
          recorder.add({ kind: "cells", cells: [], titles: [{ noteId, before, after: title }] })
          recorder.finish()
        },
        () => recorder.cancel(),
      )
    },
    [setTitle, databaseId],
  )
}
