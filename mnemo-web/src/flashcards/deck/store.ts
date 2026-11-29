import { create } from "zustand"

import type { CardStateFilter, CardType } from "@/api/types"

import type { LapsesFilter } from "./filters"

interface DeckViewState {
  deckId: string | null
  // The request uses query. Search is the box and updates on each keystroke.
  search: string
  query: string
  stateFilter: CardStateFilter
  tagFilter: string | null
  typeFilter: CardType | null
  lapsesFilter: LapsesFilter
  sortDescending: boolean
  offset: number
  // Selection never spans pages.
  selected: Set<string>

  openDeck: (deckId: string) => void
  setSearch: (search: string) => void
  commitSearch: () => void
  setStateFilter: (state: CardStateFilter) => void
  setTagFilter: (tag: string) => void
  setTypeFilter: (type: CardType | null) => void
  setLapsesFilter: (lapses: LapsesFilter) => void
  clearStateFilter: () => void
  clearTagFilter: () => void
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
  typeFilter: null,
  lapsesFilter: "any" as LapsesFilter,
  sortDescending: false,
  offset: 0,
  selected: new Set<string>(),
}

// Changing the rows on screen also drops the selection.
const RESET_PAGE = { offset: 0, selected: new Set<string>() }

export const useDeckView = create<DeckViewState>((set) => ({
  deckId: null,
  ...EMPTY,

  openDeck: (deckId) => set((state) => (state.deckId === deckId ? {} : { deckId, ...EMPTY })),

  setSearch: (search) => set({ search }),
  commitSearch: () => set((state) => (state.query === state.search ? {} : { query: state.search, ...RESET_PAGE })),

  setStateFilter: (stateFilter) => set({ stateFilter, ...RESET_PAGE }),
  setTagFilter: (tagFilter) => set({ tagFilter, ...RESET_PAGE }),
  setTypeFilter: (typeFilter) => set({ typeFilter, ...RESET_PAGE }),
  setLapsesFilter: (lapsesFilter) => set({ lapsesFilter, ...RESET_PAGE }),
  clearStateFilter: () => set({ stateFilter: "all", ...RESET_PAGE }),
  clearTagFilter: () => set({ tagFilter: null, ...RESET_PAGE }),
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
