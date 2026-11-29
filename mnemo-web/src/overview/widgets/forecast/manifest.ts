import type { WidgetManifest } from "../manifest"

export const forecastManifest: WidgetManifest = {
  widgetId: "mnemo.forecast",
  ns: "WidgetForecast",
  author: "Mnemo",
  category: "cards",
  icon: "calendar-clock",
  supportedSizes: [
    { columns: 2, rows: 1 },
    { columns: 4, rows: 1 },
    { columns: 2, rows: 2 },
  ],
  defaultSize: { columns: 2, rows: 1 },
  settings: [
    { key: "days", labelKey: "SettingDays", type: "range", defaultValue: "7", minimum: 7, maximum: 30, suffix: "d" },
  ],
}
