import type { Node as PMNode } from 'prosemirror-model'

import { colRect, normalizeRect, rowRect, type Rect } from './model'

export type Sel =
  | { kind: 'cells'; rect: Rect }
  | { kind: 'row'; at: number }
  | { kind: 'col'; at: number }

export interface TableCaret {
  readonly row: number
  readonly col: number
  readonly atStart: boolean
  readonly atEnd: boolean
}

export const selRect = (sel: Sel, node: PMNode): Rect =>
  sel.kind === 'row' ? rowRect(node, sel.at) : sel.kind === 'col' ? colRect(node, sel.at) : normalizeRect(sel.rect)
