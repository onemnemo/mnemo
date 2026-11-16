import { useCallback, useEffect, useRef, useState } from "react"

import {
  pruneCollapsedFolders,
  pruneExpandedNotes,
  readCollapsedFolders,
  readExpandedNotes,
  rememberCollapsedFolders,
  rememberExpandedNotes,
} from "@/notes/workspace/session"
import type { NoteHierarchy } from "@/library/tree/note-hierarchy"

import type { LibrarySelection } from "./selection"
import { effectiveFolderId, effectiveParentId } from "./tree-model"
import type { LibraryFolder, LibraryItem } from "./types"

function toggled(ids: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(ids)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

/**
 * Which folders are shut and which pages are open in the tree, kept across visits. Opening an item
 * that sits in a shut folder, or under a closed parent page, unfolds the way to it once.
 */
export function useLibraryExpansion({
  selection,
  folders,
  items,
  hierarchy,
  loaded,
}: {
  selection: LibrarySelection | null
  folders: readonly LibraryFolder[]
  items: readonly LibraryItem[]
  hierarchy: NoteHierarchy<LibraryItem>
  loaded: boolean
}) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(readCollapsedFolders)
  const [expandedNotes, setExpandedNotes] = useState<ReadonlySet<string>>(readExpandedNotes)

  const toggleFolder = useCallback((id: string) => setCollapsed((prev) => toggled(prev, id)), [])
  const toggleNote = useCallback((id: string) => setExpandedNotes((prev) => toggled(prev, id)), [])

  useEffect(() => rememberCollapsedFolders(collapsed), [collapsed])
  useEffect(() => rememberExpandedNotes(expandedNotes), [expandedNotes])

  // Drop deleted ids so the stored sets do not grow forever or match a reused id.
  useEffect(() => {
    if (loaded) setCollapsed((prev) => pruneCollapsedFolders(prev, folders.map((folder) => folder.id)))
  }, [loaded, folders])
  useEffect(() => {
    if (loaded) setExpandedNotes((prev) => pruneExpandedNotes(prev, items.filter((i) => i.kind === "note").map((i) => i.id)))
  }, [loaded, items])

  const revealedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!selection) {
      revealedFor.current = null
      return
    }
    const key = `${selection.kind}:${selection.id}`
    if (!loaded || revealedFor.current === key) return
    const item = items.find((candidate) => candidate.kind === selection.kind && candidate.id === selection.id)
    if (!item) return
    revealedFor.current = key

    const known = new Set(folders.map((folder) => folder.id))
    const byId = new Map(folders.map((folder) => [folder.id, folder]))
    const open: string[] = []
    // The folder holding the topmost drawn ancestor, or the item itself.
    let top = item
    const parents: string[] = []
    for (let id = hierarchy.parentOf.get(item.id); id !== undefined; id = hierarchy.parentOf.get(id)) {
      parents.push(id)
      top = items.find((candidate) => candidate.id === id) ?? top
    }
    for (let folderId = effectiveFolderId(top, known); folderId !== null && !open.includes(folderId); ) {
      open.push(folderId)
      folderId = effectiveParentId(byId.get(folderId)!, known)
    }
    if (parents.length > 0) setExpandedNotes((prev) => (parents.every((id) => prev.has(id)) ? prev : new Set([...prev, ...parents])))
    setCollapsed((prev) => (open.some((id) => prev.has(id)) ? new Set([...prev].filter((id) => !open.includes(id))) : prev))
  }, [selection, loaded, folders, items, hierarchy])

  return { collapsed, expandedNotes, toggleFolder, toggleNote }
}
