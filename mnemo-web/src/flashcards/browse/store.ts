import { create } from "zustand"

import type { CardStateFilter } from "@/api/types"

import type { LapsesFilter } from "../deck/filters"

interface BrowseViewState {
  search: string
  query: string
  stateFilter: CardStateFilter
  tagFilter: string | null
  deckFilter: string | null
  cardTypeFilter: string | null
  lapsesFilter: LapsesFilter
  sortDescending: boolean
  offset: number
  // Selection never spans pages.
  selected: Set<string>

  setSearch: (search: string) => void
  commitSearch: () => void
  setStateFilter: (state: CardStateFilter) => void
  setTagFilter: (tag: string) => void
  setDeckFilter: (deckId: string) => void
  setCardTypeFilter: (typeId: string) => void
  setLapsesFilter: (lapses: LapsesFilter) => void
  clearTagFilter: () => void
  clearDeckFilter: () => void
  clearCardTypeFilter: () => void
  clearFilters: () => void
  toggleDueSort: () => void
  setOffset: (offset: number) => void
  toggleCard: (id: string) => void
  setSelection: (selected: ReadonlySet<string>) => void
  setPageSelection: (ids: readonly string[], selected: boolean) => void
  clearSelection: () => void
}

const EMPTY = {
  search: "",
  query: "",
  stateFilter: "all" as CardStateFilter,
  tagFilter: null,
  deckFilter: null,
  cardTypeFilter: null,
  lapsesFilter: "any" as LapsesFilter,
  sortDescending: false,
  offset: 0,
  selected: new Set<string>(),
}

// Changing the rows on screen also drops the selection.
const RESET_PAGE = { offset: 0, selected: new Set<string>() }

export const useBrowseView = create<BrowseViewState>((set) => ({
  ...EMPTY,

  setSearch: (search) => set({ search }),
  commitSearch: () => set((state) => (state.query === state.search ? {} : { query: state.search, ...RESET_PAGE })),

  setStateFilter: (stateFilter) => set({ stateFilter, ...RESET_PAGE }),
  setTagFilter: (tagFilter) => set({ tagFilter, ...RESET_PAGE }),
  setDeckFilter: (deckFilter) => set({ deckFilter, ...RESET_PAGE }),
  setCardTypeFilter: (cardTypeFilter) => set({ cardTypeFilter, ...RESET_PAGE }),
  setLapsesFilter: (lapsesFilter) => set({ lapsesFilter, ...RESET_PAGE }),
  clearTagFilter: () => set({ tagFilter: null, ...RESET_PAGE }),
  clearDeckFilter: () => set({ deckFilter: null, ...RESET_PAGE }),
  clearCardTypeFilter: () => set({ cardTypeFilter: null, ...RESET_PAGE }),
  clearFilters: () => set({ ...EMPTY }),

  toggleDueSort: () => set((state) => ({ sortDescending: !state.sortDescending, ...RESET_PAGE })),
  setOffset: (offset) => set({ offset, selected: new Set() }),

  toggleCard: (id) =>
    set((state) => {
      const selected = new Set(state.selected)
      if (!selected.delete(id)) selected.add(id)
      return { selected }
    }),

  setSelection: (selected) => set({ selected: new Set(selected) }),

  setPageSelection: (ids, selected) => set({ selected: selected ? new Set(ids) : new Set() }),
  clearSelection: () => set({ selected: new Set() }),
}))
