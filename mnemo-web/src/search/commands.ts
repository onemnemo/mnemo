export type CommandGroup = "create" | "study" | "goto" | "appearance"

export type ChoiceSource = "decks" | "theme"

export type CommandId =
  | "new-page"
  | "new-database"
  | "new-deck"
  | "new-map"
  | "new-folder"
  | "study"
  | "cram"
  | "browse"
  | "go-home"
  | "go-notes"
  | "go-decks"
  | "go-maps"
  | "go-trash"
  | "go-settings"
  | "toggle-sidebar"
  | "theme"

export interface Command {
  id: CommandId
  group: CommandGroup
  label: readonly [namespace: string, key: string]
  icon: string
  choice?: ChoiceSource
  needsDecks?: boolean
  chordAction?: string
}

export const GROUP_ORDER: readonly CommandGroup[] = ["create", "study", "goto", "appearance"]

export const COMMANDS: readonly Command[] = [
  { id: "new-page", group: "create", label: ["Sidebar", "NewPage"], icon: "notes/compose" },
  { id: "new-database", group: "create", label: ["Library", "NewDatabase"], icon: "notes/database" },
  { id: "new-deck", group: "create", label: ["Library", "NewDeck"], icon: "square-stack" },
  { id: "new-map", group: "create", label: ["Mindmap", "CreateMapTitle"], icon: "network" },
  { id: "new-folder", group: "create", label: ["Library", "NewFolder"], icon: "folder" },
  { id: "study", group: "study", label: ["GlobalSearch", "CmdStudy"], icon: "graduation-cap", needsDecks: true },
  { id: "cram", group: "study", label: ["GlobalSearch", "CmdCram"], icon: "repeat-2", choice: "decks", needsDecks: true },
  { id: "browse", group: "study", label: ["Flashcards", "BrowseTitle"], icon: "list" },
  { id: "go-home", group: "goto", label: ["Sidebar", "ModeHome"], icon: "house" },
  { id: "go-notes", group: "goto", label: ["Sidebar", "ModeNotes"], icon: "notebook-text" },
  { id: "go-decks", group: "goto", label: ["Sidebar", "ModeDecks"], icon: "square-stack" },
  { id: "go-maps", group: "goto", label: ["Sidebar", "ModeMaps"], icon: "network" },
  { id: "go-trash", group: "goto", label: ["Sidebar", "Trash"], icon: "trash-2" },
  { id: "go-settings", group: "goto", label: ["Sidebar", "Settings"], icon: "settings" },
  { id: "toggle-sidebar", group: "appearance", label: ["GlobalSearch", "ActionToggleSidebar"], icon: "panel-left" },
  { id: "theme", group: "appearance", label: ["GlobalSearch", "CmdTheme"], icon: "palette", choice: "theme" },
]

export const SUGGESTED: readonly CommandId[] = ["study", "new-page", "new-database", "new-deck", "new-map"]

export function availableCommands(commands: readonly Command[], context: { hasDecks: boolean }): Command[] {
  return commands.filter((command) => !command.needsDecks || context.hasDecks)
}

export interface Match {
  score: number
  idx: number[]
}

function range(from: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => from + i)
}

export function fuzzy(name: string, query: string): Match | null {
  const haystack = name.toLowerCase()
  const needle = query.trim().toLowerCase()
  if (!needle) return null

  const at = haystack.indexOf(needle)
  if (at === 0) return { score: 80, idx: range(0, needle.length) }
  if (at > 0) return { score: haystack[at - 1] === " " ? 60 : 45, idx: range(at, needle.length) }

  const letters = needle.replace(/\s+/g, "")
  const idx: number[] = []
  let from = 0
  for (const letter of letters) {
    const found = haystack.indexOf(letter, from)
    if (found < 0) return null
    idx.push(found)
    from = found + 1
  }
  return { score: 25 - Math.min(15, idx[idx.length - 1] - idx[0] - letters.length), idx }
}

export interface CommandEntry {
  command: Command
  label: string
  chord: string | null
  disabled?: string
  match?: Match
}

export interface CommandSection {
  group: CommandGroup | null
  entries: CommandEntry[]
}

export function commandSections(entries: readonly CommandEntry[], query: string): CommandSection[] {
  if (!query.trim()) {
    return GROUP_ORDER.map((group) => ({ group, entries: entries.filter((entry) => entry.command.group === group) })).filter(
      (section) => section.entries.length > 0,
    )
  }
  const ranked = entries
    .map((entry) => ({ ...entry, match: fuzzy(entry.label, query) ?? undefined }))
    .filter((entry) => entry.match)
    .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0))
  return ranked.length > 0 ? [{ group: null, entries: ranked }] : []
}

/** The create commands a plain search lists under its results. Scattered letters are not enough to match. */
export function createMatches(entries: readonly CommandEntry[], query: string): CommandEntry[] {
  const words = query.trim().toLowerCase()
  if (!words) return []
  const create = entries.filter((entry) => entry.command.group === "create" && entry.label.toLowerCase().includes(words))
  return commandSections(create, query).flatMap((section) => section.entries)
}

export interface Choice {
  value: string
  label: string
  icon?: string
  swatch?: string
  trailing?: string
  current?: boolean
}

export interface RankedChoice {
  choice: Choice
  idx: number[]
}

export function rankChoices(choices: readonly Choice[], query: string): RankedChoice[] {
  if (!query.trim()) return choices.map((choice) => ({ choice, idx: [] }))
  return choices
    .map((choice) => ({ choice, match: fuzzy(choice.label, query) }))
    .filter((entry): entry is { choice: Choice; match: Match } => entry.match !== null)
    .sort((a, b) => b.match.score - a.match.score)
    .map((entry) => ({ choice: entry.choice, idx: entry.match.idx }))
}
