import { create } from "zustand"

import type { LibraryView, SortMode } from "./shelf"

/** Session-only: the folder being viewed and how the gallery is laid out. */
interface LibraryViewState {
  folderId: string | null
  search: string
  sort: SortMode
  view: LibraryView
  openFolder: (folderId: string | null) => void
  setSearch: (search: string) => void
  setSort: (sort: SortMode) => void
  setView: (view: LibraryView) => void
}

export const useLibraryView = create<LibraryViewState>((set) => ({
  folderId: null,
  search: "",
  sort: "recent",
  view: "grid",
  openFolder: (folderId) => set({ folderId, search: "" }),
  setSearch: (search) => set({ search }),
  setSort: (sort) => set({ sort }),
  setView: (view) => set({ view }),
}))
