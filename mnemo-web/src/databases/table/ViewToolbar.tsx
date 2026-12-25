/** The Filter, Sort and Search tools in the tab bar. */

import { useEffect, useState } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { SearchField } from "@/components/ui/search-field"
import { useT } from "@/i18n/useT"
import { isComposingKey } from "@/lib/composing"

import { usablePropertyOf } from "../model/registry"
import type { DatabaseSchema, ViewFilter, ViewSort } from "../model/schema"
import type { OpenPill } from "./FilterBar"
import { propertyLabel } from "./column-edits"
import { pickableProperties } from "./filter-model"
import { PropertyMenu } from "./PropertyMenu"
import type { ViewActions } from "./use-view-actions"

/** Debounce in ms. */
const SEARCH_DELAY = 150

const ACTIVE_CLASS = "text-accent-ink hover:text-accent-ink data-[state=open]:text-accent-ink"

/** The search text is not saved. */
function ToolbarSearch({ initial, onSearch, onClose }: { initial: string; onSearch: (text: string) => void; onClose: () => void }) {
  const t = useT()
  // The field remounts while rows are selected. It starts from the current search.
  const [text, setText] = useState(initial)

  useEffect(() => {
    const timer = window.setTimeout(() => onSearch(text), SEARCH_DELAY)
    return () => window.clearTimeout(timer)
  }, [text, onSearch])

  return (
    <div
      onKeyDownCapture={(event) => {
        if (event.key !== "Escape" || isComposingKey(event)) return
        // Keeps the side peek and the note from also handling Escape.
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
  /** Null if the table cannot be edited. Filter and Sort then show only if the view has any. */
  actions: ViewActions | null
  filters: readonly ViewFilter[]
  sorts: readonly ViewSort[]
  searchOpen: boolean
  search: string
  barOpen: boolean
  onToggleBar: () => void
  onOpenPill: (pill: OpenPill) => void
  /** Closing the field also clears the search. */
  onSearchOpen: (open: boolean) => void
  onSearch: (text: string) => void
}) {
  const t = useT()
  // Only the color shows that a button is active. Its description names the properties.
  const namesOf = (items: readonly { readonly propertyId?: string }[]) =>
    items.flatMap((item) => {
      const property = usablePropertyOf(schema, item.propertyId)
      return property ? [propertyLabel(property, t)] : []
    }).join(", ")
  return (
    <>
      {filters.length > 0 ? (
        <IconButton
          icon="list-filter"
          iconSize={16}
          label={t("NotesEditor", "DatabaseFilterButton")}
          aria-description={namesOf(filters)}
          aria-expanded={barOpen}
          data-active=""
          className={ACTIVE_CLASS}
          onClick={onToggleBar}
        />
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
          // If the bar is already open for filters this opens the sorts. It does not close the bar.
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
