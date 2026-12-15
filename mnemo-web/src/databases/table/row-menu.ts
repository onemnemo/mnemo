/** The handle menu and the right-click menu use different Radix components. They share this list of actions. */

import type { IconName } from "@/components/icon/icon-registry"
import type { TranslateFn } from "@/i18n/types"

export type RowMenuEntry =
  | {
      readonly kind: "item"
      readonly id: string
      readonly label: string
      readonly icon: IconName
      readonly danger?: boolean
      readonly run: () => void
    }
  | { readonly kind: "separator"; readonly id: string }

/** What the menu does to one row. */
export interface RowOps {
  /** True when rows open as pages. The second open action is then the side peek. */
  readonly openInPage: boolean
  open: (rowId: string) => void
  openOther: (rowId: string) => void
  duplicate: (rowId: string) => void
  trash: (rowIds: readonly string[]) => void
  /** Adds a row below this one in the same group. */
  insertBelow: (rowId: string, groupKey: string) => void
}

export function rowMenuEntries(t: TranslateFn, rowId: string, ops: RowOps): readonly RowMenuEntry[] {
  const label = (key: string) => t("NotesEditor", key)
  return [
    { kind: "item", id: "open", label: label("DatabaseRowOpen"), icon: "maximize-2", run: () => ops.open(rowId) },
    {
      kind: "item",
      id: "open-other",
      label: label(ops.openInPage ? "DatabaseRowOpenInPeek" : "DatabaseRowOpenAsPage"),
      icon: ops.openInPage ? "panel-right" : "file-text",
      run: () => ops.openOther(rowId),
    },
    { kind: "separator", id: "after-open" },
    { kind: "item", id: "duplicate", label: label("DatabaseRowDuplicate"), icon: "copy", run: () => ops.duplicate(rowId) },
    { kind: "separator", id: "after-duplicate" },
    { kind: "item", id: "trash", label: label("DatabaseRowTrash"), icon: "trash-2", danger: true, run: () => ops.trash([rowId]) },
  ]
}
