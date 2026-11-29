import type { WidgetManifest } from "../manifest"

export const deckSpotlightManifest: WidgetManifest = {
  widgetId: "mnemo.deck-spotlight",
  ns: "WidgetDeck",
  author: "Mnemo",
  category: "cards",
  icon: "square-stack",
  supportedSizes: [
    { columns: 1, rows: 1 },
    { columns: 2, rows: 1 },
    { columns: 1, rows: 2 },
  ],
  defaultSize: { columns: 1, rows: 1 },
  allowMultiple: true,
  settings: [
    // No meaningful default. An empty value means the first deck in the list.
    { key: "deck", labelKey: "SettingDeck", type: "choice", defaultValue: "", optionSource: "decks" },
  ],
}
