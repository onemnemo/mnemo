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
  /** The character that opened the editor, which replaces the value, or null to start from the value. Empty when an input method opened it: the value shows selected. */
  seed: string | null
  /** Filled with the editor's pending write, which the grid runs once when the editor closes. */
  commit: EditorCommit
  onClose: (how: EditorClose) => void
}
