/** Column widths shared by the header row, the rows and the loading rows. */
export const TRASH_GRID =
  "grid grid-cols-[34px_minmax(0,2fr)_minmax(0,1.2fr)_120px_112px_156px] items-center @max-[760px]:grid-cols-[34px_minmax(0,1fr)_128px_96px_148px]"

/** Hidden until the row is hovered or focused, always shown on touch and once anything is ticked. */
export const SHOWS_ON_HOVER =
  "opacity-0 group-focus-within/r:opacity-100 group-hover/r:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"

/** Folds away under 760px of the page's own width. */
export const FOLDS_NARROW = "@max-[760px]:hidden"
