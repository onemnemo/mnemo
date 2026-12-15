/** What a table's cell editors write with, given by the database view to its grid. */

import { createContext } from "react"

import type { DatabaseRow } from "../api"
import type { Property } from "../model/schema"
import type { CellWrites } from "./use-cell-writes"

export interface CellEditing {
  readonly databaseId: string
  readonly writes: CellWrites
  /** Includes rows that are not in the view. */
  readonly rows: readonly DatabaseRow[]
  /** Set when one editor writes to all selected rows. */
  readonly bulk?: {
    /** The rows have different values. */
    readonly mixed: boolean
    /** A multi-select adds or removes one option at a time on every row. */
    readonly multi?: {
      /** Options that every row has. */
      readonly chosen: readonly string[]
      /** Options that only some rows have. */
      readonly some: ReadonlySet<string>
      readonly toggle: (optionId: string, add: boolean) => void
    }
  }
}

/** Null where cells are read only. */
export const CellEditingContext = createContext<CellEditing | null>(null)

/** Only keyboard closes return focus to the grid. */
export type EditorClose = "enter" | "escape" | "tab" | "shift-tab" | "outside-grid" | "outside-cell"

/** The pending write of an open editor. The grid runs it once on close. */
export type EditorCommit = { current: (() => void) | null }

export interface CellEditorProps {
  gridId: string
  /** The DOM id of the cell the editor covers. */
  cellDomId: string
  row: DatabaseRow
  property: Property
  locale: string
  /** Opens under the element instead of over a cell. It stays in place if the element is removed. */
  beside?: boolean
  /** Matches the element width without the 480 px limit of table cells. */
  wide?: boolean
  /** The typed character that opened the editor and replaces the value. Null keeps the value. Empty means an input method opened it and the value is selected. */
  seed: string | null
  /** The editor stores its pending write here. The grid runs it once on close. */
  commit: EditorCommit
  onClose: (how: EditorClose) => void
}
