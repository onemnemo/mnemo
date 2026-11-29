import type { WidgetManifest } from "../manifest"
import { stripFrameless } from "../card-strip"

// It keeps three settings because dropping any would break boards that already use them.
export const recentNotesManifest: WidgetManifest = {
  widgetId: "mnemo.recent-notes",
  ns: "RecentNotes",
  author: "Mnemo",
  category: "notes",
  icon: "widgets/recent-notes",
  supportedSizes: [
    { columns: 2, rows: 1 },
    { columns: 2, rows: 2 },
    { columns: 1, rows: 2 },
    { columns: 4, rows: 1 },
  ],
  defaultSize: { columns: 2, rows: 2 },
  frameless: stripFrameless,
  settings: [
    { key: "days_to_show", labelKey: "SettingDaysToShow", type: "range", defaultValue: "7", minimum: 1, maximum: 90 },
    {
      key: "sort_by",
      labelKey: "SettingSortBy",
      type: "choice",
      defaultValue: "date",
      options: [
        { value: "date", labelKey: "SettingSortByDate" },
        { value: "modified", labelKey: "SettingSortByModified" },
      ],
    },
    { key: "limit", labelKey: "SettingLimit", type: "range", defaultValue: "5", minimum: 1, maximum: 10 },
  ],
}
