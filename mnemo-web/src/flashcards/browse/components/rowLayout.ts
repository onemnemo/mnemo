/** Holds the rows. The columns follow its width rather than the window's, since the sidebar takes a share of it. */
export const TABLE_BOX = "@container"

// Back shows from 520px, Deck and Lapses from 800px. Each cell must hide at the same width as its column.
export const ROW_GRID =
  "grid items-center gap-3 px-2 grid-cols-[15px_12px_minmax(0,1fr)_92px_84px_60px] @min-[520px]:grid-cols-[15px_12px_minmax(0,1fr)_minmax(0,1fr)_92px_84px_60px] @min-[800px]:grid-cols-[15px_12px_minmax(0,1fr)_minmax(0,1fr)_96px_92px_84px_52px_60px]"

export const BACK_CELL = "hidden min-w-0 @min-[520px]:block"

export const DECK_CELL = "hidden min-w-0 @min-[800px]:block"

export const LAPSES_CELL = "hidden text-right @min-[800px]:block"

export const ACTIONS_CELL = "flex items-center justify-end gap-1"
