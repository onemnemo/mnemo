import { useCallback, useState } from "react"

import { useRenameMindmap } from "../api"
import { focusCanvas } from "./route-guards"

/** Renaming the open map from the page bar: the state, and what committing or leaving it does. */
export function useMapRename(mapId: string | undefined, title: string | undefined, initial: boolean) {
  const [renaming, setRenaming] = useState(initial)
  const rename = useRenameMindmap()

  const settle = useCallback((refocus: boolean) => {
    setRenaming(false)
    if (refocus) focusCanvas(document)
  }, [])

  const commit = useCallback(
    (value: string, refocus: boolean) => {
      const next = value.trim()
      if (mapId && next && next !== (title ?? "")) rename.mutate({ id: mapId, title: next })
      settle(refocus)
    },
    [mapId, rename, settle, title],
  )

  return { renaming, start: useCallback(() => setRenaming(true), []), commit, cancel: settle }
}
