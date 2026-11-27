import type { Node as PMNode } from 'prosemirror-model'

import { colRect, normalizeRect, rowRect, type Rect } from './model'

/** What the chrome holds: a range of cells, or one whole row or column. */
export type Sel =
  | { kind: 'cells'; rect: Rect }
  | { kind: 'row'; at: number }
  | { kind: 'col'; at: number }

/** Where the caret is inside a table: which cell, and whether it is at either end of its text. */
export interface TableCaret {
  readonly row: number
  readonly col: number
  /** At the very start of the cell's own text, so a backward arrow leaves the cell. */
  readonly atStart: boolean
  /** ...and the same at the other end. */
  readonly atEnd: boolean
}

export const selRect = (sel: Sel, node: PMNode): Rect =>
  sel.kind === 'row' ? rowRect(node, sel.at) : sel.kind === 'col' ? colRect(node, sel.at) : normalizeRect(sel.rect)
