import type { WidgetManifest } from "../manifest"

export const leechesManifest: WidgetManifest = {
  widgetId: "mnemo.leeches",
  ns: "WidgetLeeches",
  author: "Mnemo",
  category: "cards",
  icon: "triangle-alert",
  supportedSizes: [
    { columns: 2, rows: 1 },
    { columns: 2, rows: 2 },
    { columns: 1, rows: 2 },
    { columns: 4, rows: 1 },
  ],
  defaultSize: { columns: 2, rows: 1 },
}
