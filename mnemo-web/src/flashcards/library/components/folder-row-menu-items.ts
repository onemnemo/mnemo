import type { IconName } from "@/components/icon/icon-registry"
import type { TranslateFn } from "@/i18n/types"

import type { FolderRowModel } from "../tree"

/** The folder row's verbs, shared by its overflow button and its right-click menu. */

export interface FolderMenuItem {
  readonly kind: "item"
  readonly id: string
  readonly label: string
  readonly icon?: IconName
  /** Draws the item as the suggested action. */
  readonly emphasis?: boolean
  readonly danger?: boolean
  readonly disabled?: boolean
  readonly run?: () => void
}

export interface FolderMenuSeparator {
  readonly kind: "separator"
  readonly id: string
}

export type FolderMenuEntry = FolderMenuItem | FolderMenuSeparator

export interface FolderMenuHandlers {
  readonly toggle: () => void
  readonly rename: () => void
  readonly import: () => void
  readonly export: () => void
  readonly remove: () => void
}

export function folderMenuItems({
  row,
  t,
  on,
}: {
  row: FolderRowModel
  t: TranslateFn
  on: FolderMenuHandlers
}): readonly FolderMenuEntry[] {
  const fc = (key: string) => t("Flashcards", key)

  return [
    {
      kind: "item",
      id: "toggle",
      label: row.expanded ? fc("CollapseFolder") : fc("ExpandFolder"),
      icon: row.expanded ? "common/chevron-right" : "common/chevron-down",
      emphasis: !row.expanded,
      run: on.toggle,
    },
    { kind: "separator", id: "sep.rename" },
    { kind: "item", id: "rename", label: fc("RenameFolder"), icon: "flyout/rename", run: on.rename },
    { kind: "item", id: "import", label: fc("ImportHere"), icon: "common/download", run: on.import },
    {
      kind: "item",
      id: "export",
      label: fc("Export"),
      icon: "common/upload",
      disabled: row.counts.deckCount === 0,
      run: on.export,
    },
    { kind: "separator", id: "sep.delete" },
    { kind: "item", id: "delete", label: fc("DeleteFolder"), icon: "common/trash", danger: true, run: on.remove },
  ]
}
