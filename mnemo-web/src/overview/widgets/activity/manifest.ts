import type { WidgetManifest } from "../manifest"

export const activityManifest: WidgetManifest = {
  widgetId: "mnemo.activity",
  ns: "WidgetActivity",
  author: "Mnemo",
  category: "study",
  icon: "widgets/flashcard-stats",
  supportedSizes: [
    { columns: 2, rows: 1 },
    { columns: 2, rows: 2 },
    { columns: 4, rows: 1 },
  ],
  defaultSize: { columns: 2, rows: 1 },
}
