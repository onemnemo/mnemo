import type { DatabaseRow } from "../api"
import type { RowEntry } from "../layout/row-entries"
import type { Property } from "../model/schema"
import type { ViewGroupResult } from "../view/engine"
import type { CellEditing } from "./cell-editing"
import type { GridLayout } from "./grid-keys"

/** The table as last rendered. Kept in a ref so the row callbacks stay the same and rows are not drawn again. */
export interface LiveGrid {
  readonly layout: GridLayout
  readonly entries: readonly RowEntry[]
  readonly rowOf: ReadonlyMap<string, DatabaseRow>
  /** Index of the first data row on screen. */
  readonly startRow: number
  readonly columns: readonly Property[]
  readonly offsets: readonly number[]
  /** The current groups, also while the rows are frozen. */
  readonly groups: readonly ViewGroupResult[]
  readonly selection: ReadonlySet<string>
  readonly onSelectionChange: (next: ReadonlySet<string>) => void
  readonly cellEditing: CellEditing | null
  readonly canEdit: boolean
  /** A new row was requested and its title field is not open yet. */
  readonly buffering: boolean
}

export const layoutFromScreen = ({ layout, startRow }: LiveGrid): GridLayout => ({ ...layout, startRow })
