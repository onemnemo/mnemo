import type { Property, View } from "../model/schema"

const DEFAULT_WIDTH = 200
const TITLE_WIDTH = 280
export const MIN_WIDTH = 60

function storedWidth(view: View, propertyId: string): number | null {
  const stored = view.widths?.[propertyId]
  return typeof stored === "number" && Number.isFinite(stored) ? stored : null
}

function columnWidth(view: View, propertyId: string, type: string | undefined): number {
  const width = storedWidth(view, propertyId) ?? (type === "title" ? TITLE_WIDTH : DEFAULT_WIDTH)
  return Math.max(MIN_WIDTH, Math.round(width))
}

/** Minimum, starting and maximum width per type when columns share the space. */
const SHARES: Readonly<Record<string, readonly [least: number, start: number, most: number]>> = {
  title: [260, 300, 640],
  check: [120, 120, 140],
  number: [100, 120, 200],
  date: [140, 150, 240],
  status: [140, 150, 240],
  select: [140, 150, 240],
}
/** Max width of the Name column when it is alone and the table has no rows. */
export const EMPTY_TITLE_WIDTH = 300
const OTHER_SHARE = [160, 200, 360] as const
const shareOf = ({ type }: Property) => SHARES[type ?? ""] ?? OTHER_SHARE
const sum = (widths: readonly number[]) => widths.reduce((total, width) => total + width, 0)

/**
 * Column widths for `column` pixels of space. Columns share it unless one of them has a saved width.
 * Null means not measured yet and each column uses its own width. `reach` is extra space used only when
 * the minimum widths do not fit.
 */
export function sharedWidths(columns: readonly Property[], view: View, column: number | null, reach = 0): number[] {
  if (!column || columns.some((property) => storedWidth(view, property.id) !== null)) {
    return columns.map((property) => columnWidth(view, property.id, property.type))
  }

  const least = sum(columns.map((property) => shareOf(property)[0]))
  const room = least > column ? column + reach : column
  const base = columns.map((property) => shareOf(property)[1])
  const grow = sum(base) < room
  const bound = columns.map((property) => shareOf(property)[grow ? 2 : 0])
  const widths = [...base]
  let open = base.map((_, index) => index)
  while (open.length > 0) {
    const taken = sum(widths) - sum(open.map((index) => widths[index]))
    const factor = (room - taken) / sum(open.map((index) => base[index]))
    const past = open.filter((index) => (grow ? base[index] * factor > bound[index] : base[index] * factor < bound[index]))
    if (past.length === 0) {
      for (const index of open) widths[index] = Math.floor(base[index] * factor)
      widths[open[0]] += room - sum(widths)
      break
    }
    for (const index of past) widths[index] = bound[index]
    open = open.filter((index) => !past.includes(index))
  }
  return widths
}

/** A CSS variable for each column width. Resizing does not re-render the rows. */
export const columnVar = (index: number) => `--column-${String(index)}`

export const TAIL_VAR = "--column-tail"
