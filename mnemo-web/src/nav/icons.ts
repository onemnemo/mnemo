import type { NavItemModel } from "./types"

// Keyed by route because the server icon is a desktop resource path.
const NAV_ICONS: Record<string, string> = {
  overview: "house",
  notes: "notebook-text",
  flashcards: "square-stack",
  mindmap: "network",
  settings: "settings",
}

export function navIcon(item: NavItemModel): string {
  return NAV_ICONS[item.route] ?? item.icon
}
