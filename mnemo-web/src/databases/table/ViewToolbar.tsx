/** The Filter, Sort and Search buttons on the tool side of the tab bar, and the search field that replaces the Search button. */

import { useEffect, useState } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { SearchField } from "@/components/ui/search-field"
import { useT } from "@/i18n/useT"
import { isComposingKey } from "@/lib/composing"

import type { DatabaseSchema, ViewFilter, ViewSort } from "../model/schema"
import type { OpenPill } from "./FilterBar"
import { propertyLabel } from "./column-edits"
import { pickableProperties, usablePropertyOf } from "./filter-model"
import { PropertyMenu } from "./PropertyMenu"
import type { ViewActions } from "./use-view-actions"

/** The search reaches the table this long after the last key. */
const SEARCH_DELAY = 150

/** A button whose filters or sorts are at work in the view. */
const ACTIVE_CLASS = "text-accent-ink hover:text-accent-ink data-[state=open]:text-accent-ink"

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
  filters,
  sorts,
  searchOpen,
  search,
  barOpen,
  onToggleBar,
  onOpenPill,
  onSearchOpen,
  onSearch,
}: {
  schema: DatabaseSchema
  /** Null when the table cannot be edited: Filter and Sort show only when the view has some, and open the bar. */
  actions: ViewActions | null
  filters: readonly ViewFilter[]
  sorts: readonly ViewSort[]
  searchOpen: boolean
  /** The search the table is running. */
  search: string
  barOpen: boolean
  /** Shows or hides the bar with the view's filters and sorts. */
  onToggleBar: () => void
  onOpenPill: (pill: OpenPill) => void
  /** Closing the field also drops its search. */
  onSearchOpen: (open: boolean) => void
  onSearch: (text: string) => void
}) {
  const t = useT()
  // Only the colour shows that a button is at work, so its description names the properties.
  const namesOf = (items: readonly { readonly propertyId?: string }[]) =>
    items.flatMap((item) => {
      const property = usablePropertyOf(schema, item.propertyId)
      return property ? [propertyLabel(property, t)] : []
    }).join(", ")
  return (
    <>
      {filters.length > 0 ? (
        <IconButton icon="list-filter" iconSize={16} label={t("NotesEditor", "DatabaseFilterButton")} aria-description={namesOf(filters)} aria-expanded={barOpen} data-active="" className={ACTIVE_CLASS} onClick={onToggleBar} />
      ) : actions ? (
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
      ) : null}
      {sorts.length > 0 ? (
        <IconButton
          icon="arrow-up-down"
          iconSize={16}
          label={t("NotesEditor", "DatabaseSortButton")}
          aria-description={namesOf(sorts)}
          aria-expanded={barOpen}
          data-active=""
          className={ACTIVE_CLASS}
          // With the bar already open for the filters, this goes on to the sorts instead of closing it.
          onClick={() => (barOpen && filters.length > 0 && actions ? onOpenPill({ kind: "sort" }) : onToggleBar())}
        />
      ) : actions ? (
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
      ) : null}
      {searchOpen ? (
        <ToolbarSearch initial={search} onSearch={onSearch} onClose={() => onSearchOpen(false)} />
      ) : (
        <IconButton icon="search" iconSize={16} label={t("NotesEditor", "DatabaseSearchButton")} onClick={() => onSearchOpen(true)} />
      )}
    </>
  )
}
