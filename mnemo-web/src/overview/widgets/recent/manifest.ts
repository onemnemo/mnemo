import type { WidgetManifest } from "../manifest"
import { stripFrameless } from "../card-strip"

/** The last notes and decks touched, in one list. */
export const recentManifest: WidgetManifest = {
  widgetId: "mnemo.recent",
  ns: "WidgetRecent",
  author: "Mnemo",
  category: "study",
  icon: "widgets/recent-decks",
  supportedSizes: [
    { columns: 2, rows: 1 },
    { columns: 2, rows: 2 },
    { columns: 4, rows: 1 },
    { columns: 1, rows: 2 },
  ],
  defaultSize: { columns: 2, rows: 2 },
  frameless: stripFrameless,
  settings: [{ key: "count", labelKey: "SettingCount", type: "range", defaultValue: "6", minimum: 2, maximum: 6 }],
}
