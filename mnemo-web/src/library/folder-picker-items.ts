import { compareFolders, effectiveParentId } from "./tree-model"
import type { LibraryFolder } from "./types"

export interface FolderPickerEntry {
  id: string
  label: string
  depth: number
}

/**
 * The folders as an indented tree in library order. A search returns the matching folders
 * flat, each named by its whole path so nested folders with the same name stay apart.
 */
export function folderPickerEntries(folders: readonly LibraryFolder[], query: string): FolderPickerEntry[] {
  const needle = query.trim().toLowerCase()
  if (needle) {
    const byId = new Map(folders.map((folder) => [folder.id, folder]))
    const path = (folder: LibraryFolder) => {
      const names: string[] = []
      const seen = new Set<string>()
      for (let at: LibraryFolder | undefined = folder; at && !seen.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
        seen.add(at.id)
        names.unshift(at.name)
      }
      return names.join(" / ")
    }
    return folders
      .filter((folder) => folder.name.toLowerCase().includes(needle))
      .map((folder) => ({ id: folder.id, label: path(folder), depth: 0 }))
      .sort((a, b) => a.label.localeCompare(b.label))
  }

  const known = new Set(folders.map((folder) => folder.id))
  const children = new Map<string | null, LibraryFolder[]>()
  for (const folder of folders) {
    const parent = effectiveParentId(folder, known)
    const siblings = children.get(parent)
    if (siblings) siblings.push(folder)
    else children.set(parent, [folder])
  }

  const entries: FolderPickerEntry[] = []
  const seen = new Set<string>()
  const walk = (parent: string | null, depth: number) => {
    for (const folder of [...(children.get(parent) ?? [])].sort(compareFolders)) {
      if (seen.has(folder.id)) continue
      seen.add(folder.id)
      entries.push({ id: folder.id, label: folder.name, depth })
      walk(folder.id, depth + 1)
    }
  }
  walk(null, 0)
  // A parent loop in stored data leaves folders no root reaches. They still get listed.
  for (const folder of folders) if (!seen.has(folder.id)) {
    seen.add(folder.id)
    entries.push({ id: folder.id, label: folder.name, depth: 0 })
    walk(folder.id, 1)
  }
  return entries
}
