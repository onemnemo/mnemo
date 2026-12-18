import type { IconName } from "@/components/icon/icon-registry"

import type { WidgetCategory } from "../widgets/manifest"

// All is not a category a widget can declare.
export type LibraryFilter = WidgetCategory | "all"

export interface LibraryCategory {
  id: LibraryFilter
  // Resolved against the WidgetLibrary namespace.
  labelKey: string
  icon: IconName
}

// A category with no widgets is not listed. Community has none until the extension store opens.
export const LIBRARY_CATEGORIES: readonly LibraryCategory[] = [
  { id: "all", labelKey: "CategoryAll", icon: "layout-grid" },
  { id: "study", labelKey: "CategoryStudy", icon: "graduation-cap" },
  { id: "cards", labelKey: "CategoryCards", icon: "square-stack" },
  { id: "notes", labelKey: "CategoryNotes", icon: "notes/page" },
  { id: "community", labelKey: "CategoryCommunity", icon: "store" },
]
