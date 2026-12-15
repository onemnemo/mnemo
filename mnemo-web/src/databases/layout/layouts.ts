/** The layouts a view can have, with the icon and names each one shows. */

import type { IconName } from "@/components/icon/icon-registry"

export type Layout = "table" | "board" | "list"

export interface LayoutInfo {
  readonly id: Layout
  readonly icon: IconName
  /** The view name shown while the stored name is empty. */
  readonly viewKey: string
  /** The layout name in the layout picker. */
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

/** Undefined for a layout added by a newer build. */
export function layoutInfo(layout: string | undefined): LayoutInfo | undefined {
  return LAYOUTS.find((info) => info.id === layout)
}
