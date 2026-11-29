import type { DeckSummaryDto, FolderDto } from "@/api/types"

export interface DeckOption {
  id: string
  /** "Folder / Deck", or just the deck name at the library root. */
  pathLabel: string
  /** The deck's own name, without its folder. */
  name: string
  /** The folder it sits in, empty at the library root. */
  parent: string
  /** The deck's chosen mark, or null for the neutral fallback. */
  icon: string | null
}

/**
 * The deck picker's options: root decks first, then grouped by folder name, then by deck name.
 * Only the immediate folder is named even when it is nested, matching the desktop. The label
 * is there to disambiguate same-named decks, not to draw the tree.
 */
export function deckOptions(decks: DeckSummaryDto[], folders: FolderDto[]): DeckOption[] {
  const folderNames = new Map(folders.map((folder) => [folder.id, folder.name]))

  return decks
    .map((deck) => {
      const folder = deck.folderId ? folderNames.get(deck.folderId) : undefined
      return {
        id: deck.id,
        pathLabel: folder ? `${folder} / ${deck.name}` : deck.name,
        folder: folder ?? "",
        name: deck.name,
        icon: deck.icon,
        atRoot: deck.folderId === null,
      }
    })
    .sort(
      (a, b) =>
        Number(b.atRoot) - Number(a.atRoot) ||
        a.folder.localeCompare(b.folder, undefined, { sensitivity: "accent" }) ||
        a.name.localeCompare(b.name, undefined, { sensitivity: "accent" }),
    )
    .map(({ id, pathLabel, name, folder, icon }) => ({ id, pathLabel, name, parent: folder, icon }))
}

export interface DeckOptionGroup {
  /** The folder name, empty for the decks at the library root. */
  parent: string
  options: DeckOption[]
}

/**
 * Groups options already ordered by `deckOptions` under their folder. A search returns one
 * ungrouped list of the options whose folder or name contains the query.
 */
export function groupDeckOptions(options: DeckOption[], query: string): DeckOptionGroup[] {
  const needle = query.trim().toLowerCase()
  if (needle) {
    const hits = options.filter((option) => option.pathLabel.toLowerCase().includes(needle))
    return hits.length ? [{ parent: "", options: hits }] : []
  }
  const groups: DeckOptionGroup[] = []
  for (const option of options) {
    const last = groups.at(-1)
    if (last && last.parent === option.parent) last.options.push(option)
    else groups.push({ parent: option.parent, options: [option] })
  }
  return groups
}
