import type { Property, View } from "../model/schema"

export const DEFAULT_WIDTH = 200
export const TITLE_WIDTH = 280
export const MIN_WIDTH = 60

function storedWidth(view: View, propertyId: string): number | null {
  const stored = view.widths?.[propertyId]
  return typeof stored === "number" && Number.isFinite(stored) ? stored : null
}

function columnWidth(view: View, propertyId: string, type: string | undefined): number {
  const width = storedWidth(view, propertyId) ?? (type === "title" ? TITLE_WIDTH : DEFAULT_WIDTH)
  return Math.max(MIN_WIDTH, Math.round(width))
}

/** The least a column takes when the columns share the room, what it starts from, and the most. */
const SHARES: Readonly<Record<string, readonly [least: number, start: number, most: number]>> = {
  title: [260, 300, 640],
  check: [120, 120, 140],
  number: [100, 120, 200],
  date: [140, 150, 240],
  status: [140, 150, 240],
  select: [140, 150, 240],
}
/** The most a lone Name column takes while the table has no rows, so what comes after it stays close. */
export const EMPTY_TITLE_WIDTH = 300
const OTHER_SHARE = [160, 200, 360] as const
const shareOf = ({ type }: Property) => SHARES[type ?? ""] ?? OTHER_SHARE
const sum = (widths: readonly number[]) => widths.reduce((total, width) => total + width, 0)

/**
 * The width of each column in a table with `column` of room for them. They share the room until one of them has a width
 * of its own. A room too narrow for the least widths leaves the table to scroll sideways, and one too wide
 * for the most leaves the rest empty. Without a measured room each column has its own width. Columns that
 * need more than the room share the `reach` past it as well.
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

/** The variable the grid keeps a column's width in, so a new width draws no row again. */
export const columnVar = (index: number) => `--column-${String(index)}`

/** The variable for the space after the last column. */
export const TAIL_VAR = "--column-tail"
