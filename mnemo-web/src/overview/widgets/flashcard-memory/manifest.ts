import type { WidgetManifest } from "../manifest"

// The id stays flashcard-memory because saved boards store it.
export const flashcardMemoryManifest: WidgetManifest = {
  widgetId: "mnemo.flashcard-memory",
  ns: "WidgetRetention",
  author: "Mnemo",
  category: "cards",
  icon: "widgets/flashcard-memory",
  supportedSizes: [
    { columns: 1, rows: 1 },
    { columns: 2, rows: 1 },
    { columns: 2, rows: 2 },
  ],
  defaultSize: { columns: 2, rows: 1 },
}
