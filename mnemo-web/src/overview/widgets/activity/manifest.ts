import type { WidgetManifest } from "../manifest"

/**
 * Every day studied over the last year.
 *
 * Four wide fits the whole year: 52 columns of the largest square the height allows, with the
 * widest gap, come to under the content width.
 */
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
