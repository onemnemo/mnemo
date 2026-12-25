import { useCallback, useEffect, useMemo, useState } from "react"

import type { ViewResult } from "../view/engine"
import { readCollapsed, writeCollapsed } from "./collapsed-groups"

const NO_GROUPS: ReadonlySet<string> = new Set()

/** The collapsed groups of the open view. */
export function useCollapsedGroups(databaseId: string, viewId: string | undefined, result: ViewResult | undefined, isBoard: boolean) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => readCollapsed(databaseId))
  const toggleGroup = useCallback(
    (groupKey: string) => {
      const key = `${viewId ?? ""}:${groupKey}`
      setCollapsed((current) => {
        const next = new Set(current)
        if (!next.delete(key)) next.add(key)
        return next
      })
    },
    [viewId],
  )
  useEffect(() => {
    writeCollapsed(databaseId, collapsed)
  }, [databaseId, collapsed])
  // Collapsed groups are stored per view id. A board ignores groups collapsed while the view was a table.
  const collapsedHere = useMemo(() => {
    if (isBoard) return NO_GROUPS
    const prefix = `${viewId ?? ""}:`
    const keys = new Set<string>()
    for (const key of collapsed) if (key.startsWith(prefix)) keys.add(key.slice(prefix.length))
    return keys
  }, [collapsed, viewId, isBoard])

  const setAllGroups = useCallback(
    (collapse: boolean) => {
      const prefix = `${viewId ?? ""}:`
      setCollapsed((current) => {
        const next = new Set(current)
        for (const group of result?.groups ?? []) {
          if (group.key === "all") continue
          if (collapse) next.add(prefix + group.key)
          else next.delete(prefix + group.key)
        }
        return next
      })
    },
    [viewId, result],
  )

  return { collapsedHere, toggleGroup, setAllGroups }
}
