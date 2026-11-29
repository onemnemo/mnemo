import type { TranslateFn } from "@/i18n/types"

import { rowDescription, rowTitle, SETTINGS_NS } from "./labels"
import { isRowHidden, visibleCategories } from "./schema"
import type { SettingsCategory, SettingsSchemaContext, SettingsRow } from "./types"

// Filters the schema the page renders so no second description can drift from the screen.

export interface SettingsSearchMatch {
  categoryId: string
  breadcrumb: string
  row: SettingsRow
}

/** Substring match only to match the desktop. Storage keys are not searched. */
export function searchSettings(
  query: string,
  t: TranslateFn,
  context: SettingsSchemaContext,
): SettingsSearchMatch[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return []

  const matches: SettingsSearchMatch[] = []

  for (const category of visibleCategories(context)) {
    const categoryTitle = t("Settings", category.title)

    for (const group of category.groups) {
      const groupTitle = group.title ? t("Settings", group.title) : ""
      const breadcrumb = groupTitle ? `${categoryTitle} › ${groupTitle}` : categoryTitle

      for (const row of group.rows) {
        if (row.kind === "subheader" || row.kind === "notice") continue
        if (isRowHidden(row, context)) continue
        if (!rowMatches(row, needle, t)) continue

        matches.push({ categoryId: category.id, breadcrumb, row })
      }
    }
  }

  return matches
}

function rowMatches(row: SettingsRow, needle: string, t: TranslateFn): boolean {
  const haystack = `${rowTitle(row, t)}\n${rowDescription(row, t)}`.toLocaleLowerCase()
  return haystack.includes(needle)
}

/** Needed because a bespoke page such as Keyboard has no rows to match. */
export function searchCategories(
  query: string,
  t: TranslateFn,
  context: SettingsSchemaContext,
): SettingsCategory[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return []

  return visibleCategories(context).filter((category) => {
    const keywords = category.keywords?.join("\n") ?? ""
    const haystack = `${t(SETTINGS_NS, category.title)}\n${keywords}`
    return haystack.toLocaleLowerCase().includes(needle)
  })
}
