/** What a table's cell editors write with, given by the database view to its grid. */

import { createContext } from "react"

import type { DatabaseRow } from "../api"
import type { Property } from "../model/schema"
import type { CellWrites } from "./use-cell-writes"

export interface CellEditing {
  readonly databaseId: string
  readonly writes: CellWrites
  /** Every row of the database, including rows the view does not show. */
  readonly rows: readonly DatabaseRow[]
  /** Set while one editor writes to every ticked row. */
  readonly bulk?: {
    /** The rows do not hold the same value. */
    readonly mixed: boolean
    /** A multi-select, where each option is added to or taken off every row on its own. */
    readonly multi?: {
      /** The options every row holds. */
      readonly chosen: readonly string[]
      /** The options only some rows hold. */
      readonly some: ReadonlySet<string>
      readonly toggle: (optionId: string, add: boolean) => void
    }
  }
}

/** Null where cells are read only. */
export const CellEditingContext = createContext<CellEditing | null>(null)

/** How an open editor closed. Only the keyboard ones give focus back to the grid. */
export type EditorClose = "enter" | "escape" | "tab" | "shift-tab" | "outside-grid" | "outside-cell"

/** The edit an open editor holds back until it closes, run once by the grid. */
export type EditorCommit = { current: (() => void) | null }

export interface CellEditorProps {
  gridId: string
  /** The DOM id of the cell the editor covers. */
  cellDomId: string
  row: DatabaseRow
  property: Property
  locale: string
  /** The editor opens under the element rather than over a cell, and stays put if the element goes. */
  beside?: boolean
  /** The field is as wide as the element it covers, however wide that is. A table cell's field stops growing at 480 px. */
  wide?: boolean
  /** The character that opened the editor, which replaces the value, or null to start from the value. Empty when an input method opened it: the value shows selected. */
  seed: string | null
  /** Filled with the editor's pending write, which the grid runs once when the editor closes. */
  commit: EditorCommit
  onClose: (how: EditorClose) => void
}
