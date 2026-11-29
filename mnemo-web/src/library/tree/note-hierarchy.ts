import type { NoteSummaryDto } from "@/api/types"

export interface HierarchyNote {
  id: string
  parentNoteId: string | null
}

export interface NoteHierarchy<T extends HierarchyNote = NoteSummaryDto> {
  tops: readonly T[]
  childrenOf: ReadonlyMap<string, readonly T[]>
  parentOf: ReadonlyMap<string, string>
}

export function buildNoteHierarchy<T extends HierarchyNote>(
  notes: readonly T[],
  folderOf: (note: T) => string | null,
): NoteHierarchy<T> {
  const byId = new Map(notes.map((note) => [note.id, note]))
  const parentOf = new Map<string, string>()
  for (const note of notes) {
    const parent = note.parentNoteId && note.parentNoteId !== note.id ? byId.get(note.parentNoteId) : undefined
    if (parent && folderOf(parent) === folderOf(note)) parentOf.set(note.id, parent.id)
  }

  const stored = new Map<string, string[]>()
  for (const [id, parentId] of parentOf) {
    const list = stored.get(parentId)
    if (list) list.push(id)
    else stored.set(parentId, [id])
  }

  const reached = new Set<string>()
  const reach = (startId: string) => {
    const pending = [startId]
    while (pending.length > 0) {
      const id = pending.pop()!
      if (reached.has(id)) continue
      reached.add(id)
      for (const childId of stored.get(id) ?? []) pending.push(childId)
    }
  }

  for (const note of notes) if (!parentOf.has(note.id)) reach(note.id)
  // Unreached notes hang off a parent loop so the loop is cut here.
  for (const note of notes) {
    if (reached.has(note.id)) continue
    const walked = new Set<string>()
    let loopId = note.id
    while (!walked.has(loopId)) {
      walked.add(loopId)
      loopId = parentOf.get(loopId)!
    }
    parentOf.delete(loopId)
    reach(loopId)
  }

  const tops: T[] = []
  const childrenOf = new Map<string, T[]>()
  for (const note of notes) {
    const parentId = parentOf.get(note.id)
    if (parentId === undefined) {
      tops.push(note)
      continue
    }
    const list = childrenOf.get(parentId)
    if (list) list.push(note)
    else childrenOf.set(parentId, [note])
  }
  return { tops, childrenOf, parentOf }
}

export function drawnAncestors(id: string, hierarchy: Pick<NoteHierarchy, "parentOf">): string[] {
  const chain: string[] = []
  let parentId = hierarchy.parentOf.get(id)
  while (parentId !== undefined) {
    chain.push(parentId)
    parentId = hierarchy.parentOf.get(parentId)
  }
  return chain.reverse()
}

// Stops at a repeat because stored data can hold a loop.
export function storedAncestors(
  note: NoteSummaryDto,
  notesById: ReadonlyMap<string, NoteSummaryDto>,
): NoteSummaryDto[] {
  const chain: NoteSummaryDto[] = []
  const seen = new Set<string>([note.id])
  let parentId = note.parentNoteId
  while (parentId && notesById.has(parentId) && !seen.has(parentId)) {
    seen.add(parentId)
    const parent = notesById.get(parentId)!
    chain.push(parent)
    parentId = parent.parentNoteId
  }
  return chain.reverse()
}
