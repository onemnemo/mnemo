/** The Filter, Sort and Search buttons on the tool side of the tab bar, and the search field that replaces the Search button. */

import { useEffect, useState } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { SearchField } from "@/components/ui/search-field"
import { useT } from "@/i18n/useT"
import { isComposingKey } from "@/lib/composing"

import type { DatabaseSchema } from "../model/schema"
import type { OpenPill } from "./FilterBar"
import { pickableProperties } from "./filter-model"
import { PropertyMenu } from "./PropertyMenu"
import type { ViewActions } from "./use-view-actions"

/** The search reaches the table this long after the last key. */
const SEARCH_DELAY = 150

/** The field in the tools. What is typed is not saved; Escape clears it and closes the field. */
function ToolbarSearch({ initial, onSearch, onClose }: { initial: string; onSearch: (text: string) => void; onClose: () => void }) {
  const t = useT()
  // The field remounts while rows are ticked, so it starts from the search the table is running.
  const [text, setText] = useState(initial)

  useEffect(() => {
    const timer = window.setTimeout(() => onSearch(text), SEARCH_DELAY)
    return () => window.clearTimeout(timer)
  }, [text, onSearch])

  return (
    <div
      onKeyDownCapture={(event) => {
        if (event.key !== "Escape" || isComposingKey(event)) return
        // The side peek and the note would take this Escape for themselves.
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
      onBlur={(event) => {
        if (text === "" && !event.currentTarget.contains(event.relatedTarget)) onClose()
      }}
    >
      <SearchField autoFocus value={text} onChange={setText} placeholder={t("NotesEditor", "DatabaseSearchPlaceholder")} className="h-7 w-44" />
    </div>
  )
}

export function ViewToolbar({
  schema,
  actions,
  filterCount,
  sortCount,
  searchOpen,
  search,
  onToggleBar,
  onOpenPill,
  onSearchOpen,
  onSearch,
}: {
  schema: DatabaseSchema
  /** Null when the table cannot be edited: only Search shows. */
  actions: ViewActions | null
  filterCount: number
  sortCount: number
  searchOpen: boolean
  /** The search the table is running. */
  search: string
  /** The Filter button when the view already has filters: show or hide the bar. */
  onToggleBar: () => void
  onOpenPill: (pill: OpenPill) => void
  /** Closing the field also drops its search. */
  onSearchOpen: (open: boolean) => void
  onSearch: (text: string) => void
}) {
  const t = useT()
  return (
    <>
      {actions ? (
        <>
          {filterCount === 0 ? (
            <PropertyMenu
              properties={pickableProperties(schema)}
              align="end"
              onPick={(property) =>
                void actions.addFilter(property).then((id) => {
                  if (id !== null) onOpenPill({ kind: "filter", id })
                })
              }
            >
              <IconButton icon="list-filter" iconSize={16} label={t("NotesEditor", "DatabaseFilterButton")} />
            </PropertyMenu>
          ) : (
            <IconButton icon="list-filter" iconSize={16} label={t("NotesEditor", "DatabaseFilterButton")} onClick={onToggleBar} />
          )}
          {sortCount === 0 ? (
            <PropertyMenu
              properties={pickableProperties(schema)}
              align="end"
              onPick={(property) =>
                void actions.addSort(property.id).then((ok) => {
                  if (ok) onOpenPill({ kind: "sort" })
                })
              }
            >
              <IconButton icon="arrow-up-down" iconSize={16} label={t("NotesEditor", "DatabaseSortButton")} />
            </PropertyMenu>
          ) : (
            <IconButton icon="arrow-up-down" iconSize={16} label={t("NotesEditor", "DatabaseSortButton")} onClick={() => onOpenPill({ kind: "sort" })} />
          )}
        </>
      ) : null}
      {searchOpen ? (
        <ToolbarSearch initial={search} onSearch={onSearch} onClose={() => onSearchOpen(false)} />
      ) : (
        <IconButton icon="search" iconSize={16} label={t("NotesEditor", "DatabaseSearchButton")} onClick={() => onSearchOpen(true)} />
      )}
    </>
  )
}
