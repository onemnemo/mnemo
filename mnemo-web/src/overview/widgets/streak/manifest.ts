import type { WidgetManifest } from "../manifest"

export const streakManifest: WidgetManifest = {
  widgetId: "mnemo.streak",
  ns: "WidgetStreak",
  author: "Mnemo",
  category: "study",
  icon: "flame",
  supportedSizes: [
    { columns: 1, rows: 1 },
    { columns: 2, rows: 1 },
    { columns: 4, rows: 1 },
  ],
  defaultSize: { columns: 1, rows: 1 },
}
