import type { LibraryFilter, LibraryKind } from "@/library/types"

export type Mode = "home" | "notes" | "decks" | "maps"

export const COMPACT_LABELS: Record<Mode, string> = {
  home: "ModeHome",
  notes: "ModeNotes",
  decks: "ModeDecks",
  maps: "ModeMaps",
}

interface ModeEntry {
  value: Mode
  label: string
  icon: string
  routes: readonly string[]
  filter: LibraryKind | "all"
  section: string
}

export const MODES: readonly ModeEntry[] = [
  { value: "home", label: "AllItems", icon: "sidebar/all", routes: ["overview"], filter: "all", section: "SectionLibrary" },
  { value: "notes", label: "Notes", icon: "sidebar/pages", routes: ["notes"], filter: "note", section: "SectionPages" },
  {
    value: "decks",
    label: "Flashcards",
    icon: "sidebar/cards",
    routes: ["flashcards", "flashcard-deck", "flashcard-browse", "flashcard-session", "flashcard-test"],
    filter: "deck",
    section: "SectionDecks",
  },
  { value: "maps", label: "Mindmap", icon: "sidebar/nodes", routes: ["mindmap"], filter: "map", section: "SectionMaps" },
]

export interface Preferences {
  layout: "dropdown" | "list" | "compact"
  hidden: Mode[]
}

export const NAVIGATION_KEY = "mnemo.shell.navigation"

export function readNavigation(): Preferences {
  const defaults: Preferences = { layout: "dropdown", hidden: [] }
  try {
    const saved = JSON.parse(localStorage.getItem(NAVIGATION_KEY) ?? "null")
    if (!Array.isArray(saved?.hidden)) return defaults
    const modules = MODES.slice(1)
    const hidden = modules.filter(({ value }) => saved.hidden.includes(value)).map(({ value }) => value)
    return {
      layout: saved.layout === "list" || saved.layout === "compact" ? saved.layout : "dropdown",
      hidden: hidden.length < modules.length ? hidden : [],
    }
  } catch {
    return defaults
  }
}

export function navigation(mode: Mode, hidden: readonly Mode[]) {
  const entries = MODES.filter(({ value }) => !hidden.includes(value))
  const modules = entries.slice(1)
  const active = modules.length === 1 ? modules[0] : entries.find(({ value }) => value === mode) ?? entries[0]
  const filter: LibraryFilter = active.filter === "all" && hidden.length > 0
    ? modules.flatMap(({ filter }) => filter === "all" ? [] : [filter])
    : active.filter
  return { entries, active, filter, first: modules[0] }
}
