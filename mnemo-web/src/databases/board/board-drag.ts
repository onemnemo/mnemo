/** Where a dragged card would land on a board, from the pointer and the measured boxes of columns and cards. Pure. */

export interface CardBox {
  readonly id: string
  readonly top: number
  readonly bottom: number
}

export interface ColumnBox {
  readonly key: string
  readonly left: number
  readonly right: number
  /** The top of the column element, which the drop line is drawn from. */
  readonly top: number
  /** Where a first card would start, under the column's header. */
  readonly bodyTop: number
  readonly takesCards: boolean
  /** The cards the column shows, top to bottom. */
  readonly cards: readonly CardBox[]
}

export interface BoardDropPlace {
  readonly columnKey: string
  /** The gap the card goes into, counting the column's cards without the dragged one. */
  readonly index: number
  readonly afterRowId?: string
  readonly beforeRowId?: string
  /** The drop line's offset from the top of the column. */
  readonly lineTop: number
  /** The card would land where it already is. */
  readonly unchanged: boolean
}

/** Half the space between two cards, where the line is drawn. */
export const CARD_GAP = 8
const HALF_GAP = CARD_GAP / 2

function columnAt(columns: readonly ColumnBox[], x: number): ColumnBox | undefined {
  const inside = columns.find((column) => x >= column.left && x <= column.right)
  if (inside) return inside
  let best: ColumnBox | undefined
  let distance = Infinity
  for (const column of columns) {
    const away = x < column.left ? column.left - x : x - column.right
    if (away < distance) {
      distance = away
      best = column
    }
  }
  return best
}

/** The place under the pointer, or null where the card cannot go: a column that takes no cards. */
export function boardDropPlace(columns: readonly ColumnBox[], x: number, y: number, dragged: { readonly id: string; readonly columnKey: string }): BoardDropPlace | null {
  const column = columnAt(columns, x)
  if (!column) return null
  const home = column.key === dragged.columnKey
  if (!home && !column.takesCards) return null
  const cards = column.cards.filter((card) => card.id !== dragged.id)
  let index = 0
  while (index < cards.length && y > (cards[index].top + cards[index].bottom) / 2) index++
  const after = cards[index - 1]
  const before = cards[index]
  const lineY = after ? after.bottom + HALF_GAP : before ? before.top - HALF_GAP : column.bodyTop
  let unchanged = false
  if (home) {
    const from = column.cards.findIndex((card) => card.id === dragged.id)
    unchanged = from === index
  }
  return {
    columnKey: column.key,
    index,
    ...(after ? { afterRowId: after.id } : {}),
    ...(before ? { beforeRowId: before.id } : {}),
    lineTop: lineY - column.top,
    unchanged,
  }
}
