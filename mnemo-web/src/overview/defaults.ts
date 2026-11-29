import type { OverviewLayoutDto, WidgetInstanceDto } from "@/api/types"

import { createDefaultSettings, nearestSupportedSize, type ManifestLookup } from "./widgets/manifest"

// Mirrors OverviewLayout.CurrentSchemaVersion. The host re-stamps it on save.
export const OVERVIEW_SCHEMA_VERSION = 3

// Mirrors OverviewLayout.DefaultProfileId.
export const DEFAULT_PROFILE_ID = "default"

export interface DefaultBoardEntry {
  widgetId: string
  column: number
  row: number
  columns: number
  rows: number
}

// Coordinates are literal. A seeded board is placed before the layout engine runs.
export const DEFAULT_BOARD_TEMPLATE: readonly DefaultBoardEntry[] = [
  { widgetId: "mnemo.recent", column: 0, row: 0, columns: 4, rows: 1 },
  { widgetId: "mnemo.today", column: 0, row: 1, columns: 4, rows: 1 },
  { widgetId: "mnemo.streak", column: 0, row: 2, columns: 1, rows: 1 },
  { widgetId: "mnemo.flashcard-memory", column: 1, row: 2, columns: 1, rows: 1 },
  { widgetId: "mnemo.forecast", column: 2, row: 2, columns: 2, rows: 1 },
  { widgetId: "mnemo.activity", column: 0, row: 3, columns: 2, rows: 1 },
  { widgetId: "mnemo.recent-notes", column: 2, row: 3, columns: 2, rows: 1 },
]

// Only call when the load says never saved. A failed read also has no board.
export function seedDefaultLayout(
  manifest: ManifestLookup,
  newInstanceId: () => string = () => crypto.randomUUID(),
): OverviewLayoutDto {
  const widgets: WidgetInstanceDto[] = []

  for (const entry of DEFAULT_BOARD_TEMPLATE) {
    const found = manifest(entry.widgetId)
    // Skip widgets this build does not register because there is no manifest to size them from.
    if (!found) continue

    widgets.push({
      instanceId: newInstanceId(),
      widgetId: entry.widgetId,
      // The template spans are a request. A manifest may drop one.
      size: nearestSupportedSize(found, { columns: entry.columns, rows: entry.rows }),
      column: entry.column,
      row: entry.row,
      // Position among seeded widgets so a skipped entry leaves no gap.
      order: widgets.length,
      settings: createDefaultSettings(found),
    })
  }

  return { schemaVersion: OVERVIEW_SCHEMA_VERSION, profileId: DEFAULT_PROFILE_ID, widgets }
}
