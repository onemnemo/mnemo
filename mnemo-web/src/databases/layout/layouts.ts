/** The layouts a view can have, with the icon and names each one shows. */

import type { IconName } from "@/components/icon/icon-registry"

export type Layout = "table" | "board" | "list"

export interface LayoutInfo {
  readonly id: Layout
  readonly icon: IconName
  /** The name a view of this layout has when nobody named it, and the name a new one gets. */
  readonly viewKey: string
  /** The name of the layout in the layout picker. */
  readonly layoutKey: string
}

export const LAYOUTS: readonly LayoutInfo[] = [
  { id: "table", icon: "notes/table", viewKey: "DatabaseViewTable", layoutKey: "DatabaseLayoutTable" },
  { id: "board", icon: "notes/database-board", viewKey: "DatabaseViewBoard", layoutKey: "DatabaseLayoutBoard" },
  { id: "list", icon: "list", viewKey: "DatabaseViewList", layoutKey: "DatabaseLayoutList" },
]

/** The layouts this build draws. A view of any other layout shows its Name column with a note. */
export const DRAWN: ReadonlySet<Layout> = new Set(["table", "list"])

export const isDrawn = (layout: string | undefined): layout is Layout => DRAWN.has(layout as Layout)

/** The layout's details, or undefined for one a newer build added. */
export function layoutInfo(layout: string | undefined): LayoutInfo | undefined {
  return LAYOUTS.find((info) => info.id === layout)
}
