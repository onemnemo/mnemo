/** The layouts a view can have, with the icon and names each one shows. */

import type { IconName } from "@/components/icon/icon-registry"

export type Layout = "table" | "board" | "list"

export interface LayoutInfo {
  readonly id: Layout
  readonly icon: IconName
  /** What a view of this layout is called while its stored name is empty. */
  readonly viewKey: string
  /** The name of the layout in the layout picker. */
  readonly layoutKey: string
}

export const LAYOUTS: readonly LayoutInfo[] = [
  { id: "table", icon: "notes/table", viewKey: "DatabaseViewTable", layoutKey: "DatabaseLayoutTable" },
  { id: "board", icon: "notes/database-board", viewKey: "DatabaseViewBoard", layoutKey: "DatabaseLayoutBoard" },
  { id: "list", icon: "list", viewKey: "DatabaseViewList", layoutKey: "DatabaseLayoutList" },
]

/** The layout's details, or undefined for one a newer build added. */
export function layoutInfo(layout: string | undefined): LayoutInfo | undefined {
  return LAYOUTS.find((info) => info.id === layout)
}

/** Whether this build draws the layout. A view of any other one shows its Name column with a note. */
export const isDrawn = (layout: string | undefined): layout is Layout => layoutInfo(layout) !== undefined
