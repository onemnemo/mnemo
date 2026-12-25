/** The bar with the filters and sorts of the open view. */

import { useCallback, useEffect, useMemo, useState } from "react"

import { itemsOf, type Property, type View } from "../model/schema"
import type { ViewResult } from "../view/engine"
import type { OpenPill } from "./FilterBar"
import type { ViewActions } from "./use-view-actions"

export function useFilterBar(view: View | undefined, result: ViewResult | undefined, viewActions: ViewActions | null) {
  const [openPill, setOpenPill] = useState<OpenPill | null>(null)
  const [barOpen, setBarOpen] = useState(false)
  const filters = itemsOf(view?.filters)
  const sorts = itemsOf(view?.sorts)
  const hasBarContent = filters.length > 0 || sorts.length > 0
  const inactiveFilterIds = useMemo(() => new Set(result?.inactiveFilterIds), [result])
  const inactiveSortIds = useMemo(() => new Set(result?.inactiveSortIds), [result])
  // Close the bar when the last filter or sort is removed. It then stays closed for the next one.
  useEffect(() => {
    if (!hasBarContent) setBarOpen(false)
  }, [hasBarContent])
  const showPill = useCallback((pill: OpenPill | null) => {
    if (pill) setBarOpen(true)
    setOpenPill(pill)
  }, [])
  const filterColumn = useCallback(
    (property: Property) => {
      const existing = itemsOf(view?.filters).find((filter) => filter.propertyId === property.id)
      if (existing) {
        showPill({ kind: "filter", id: existing.id })
        return
      }
      void viewActions?.addFilter(property).then((id) => {
        if (id !== null) showPill({ kind: "filter", id })
      })
    },
    [view, viewActions, showPill],
  )
  const closeBar = useCallback(() => {
    setOpenPill(null)
    setBarOpen(false)
  }, [])

  return { filters, sorts, hasBarContent, inactiveFilterIds, inactiveSortIds, openPill, setOpenPill, barOpen, setBarOpen, showPill, filterColumn, closeBar }
}
