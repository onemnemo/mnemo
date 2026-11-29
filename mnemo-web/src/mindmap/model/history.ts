import { isEmptyDelta, type MindmapRestoreDelta } from "./delta"

export interface HistoryEntry {
  undo: MindmapRestoreDelta
  redo: MindmapRestoreDelta
  label: string
  coalesceKey?: string | null
}

export interface HistoryState {
  past: HistoryEntry[]
  future: HistoryEntry[]
  revision: number
}

const LIMIT = 120

export function emptyHistory(revision = 0): HistoryState {
  return { past: [], future: [], revision }
}

export function record(state: HistoryState, entry: HistoryEntry, revision: number): HistoryState {
  if (isEmptyDelta(entry.undo) && isEmptyDelta(entry.redo)) {
    return { ...state, revision }
  }

  const top = state.past[state.past.length - 1]
  const folds =
    entry.coalesceKey != null && top !== undefined && top.coalesceKey === entry.coalesceKey

  if (folds) {
    const merged: HistoryEntry = {
      undo: mergeDeltas(entry.undo, top.undo),
      redo: mergeDeltas(top.redo, entry.redo),
      label: entry.label,
      coalesceKey: entry.coalesceKey,
    }
    return { past: [...state.past.slice(0, -1), merged], future: [], revision }
  }

  return { past: [...state.past, entry].slice(-LIMIT), future: [], revision }
}

export function settle(state: HistoryState, revision: number): HistoryState {
  return { ...state, revision }
}

export function topCreated(state: HistoryState, id: string): boolean {
  const top = state.past[state.past.length - 1]
  return (
    top !== undefined &&
    (top.undo.removeElementIds ?? []).includes(id) &&
    (top.redo.elements ?? []).some((element) => element.id === id)
  )
}

export function retract(state: HistoryState, revision: number): HistoryState {
  return { past: state.past.slice(0, -1), future: [], revision }
}

export function undo(state: HistoryState): { entry: HistoryEntry; next: HistoryState } | null {
  const entry = state.past[state.past.length - 1]
  if (!entry) {
    return null
  }
  return {
    entry,
    next: { ...state, past: state.past.slice(0, -1), future: [...state.future, entry] },
  }
}

export function redo(state: HistoryState): { entry: HistoryEntry; next: HistoryState } | null {
  const entry = state.future[state.future.length - 1]
  if (!entry) {
    return null
  }
  return {
    entry,
    next: { ...state, past: [...state.past, entry], future: state.future.slice(0, -1) },
  }
}

export function canUndo(state: HistoryState): boolean {
  return state.past.length > 0
}

export function canRedo(state: HistoryState): boolean {
  return state.future.length > 0
}

export function undoLabel(state: HistoryState): string | undefined {
  return state.past[state.past.length - 1]?.label
}

export function redoLabel(state: HistoryState): string | undefined {
  return state.future[state.future.length - 1]?.label
}

export function mergeDeltas(first: MindmapRestoreDelta, second: MindmapRestoreDelta): MindmapRestoreDelta {
  const removedElements = new Set(second.removeElementIds ?? [])
  const removedEdges = new Set(second.removeEdgeIds ?? [])
  const removedClusters = new Set(second.removeClusterRootIds ?? [])

  return {
    elements: mergeById(first.elements ?? [], second.elements ?? [], removedElements),
    edges: mergeById(first.edges ?? [], second.edges ?? [], removedEdges),
    clusters: mergeBy(
      (first.clusters ?? []).filter((c) => !removedClusters.has(c.rootId)),
      second.clusters ?? [],
      (c) => c.rootId,
    ),
    removeElementIds: union(first.removeElementIds, second.removeElementIds),
    removeEdgeIds: union(first.removeEdgeIds, second.removeEdgeIds),
    removeClusterRootIds: union(first.removeClusterRootIds, second.removeClusterRootIds),
    elementPlacements: mergeById(first.elementPlacements ?? [], second.elementPlacements ?? [], removedElements),
    edgePlacements: mergeById(first.edgePlacements ?? [], second.edgePlacements ?? [], removedEdges),
    canvas: second.canvas ?? first.canvas,
    title: second.title ?? first.title,
  }
}

function mergeById<T extends { id: string }>(first: T[], second: T[], removed: Set<string>): T[] {
  const merged = new Map<string, T>()
  for (const item of first) {
    if (!removed.has(item.id)) {
      merged.set(item.id, item)
    }
  }
  for (const item of second) {
    merged.set(item.id, item)
  }
  return [...merged.values()]
}

function mergeBy<T>(first: T[], second: T[], key: (item: T) => string): T[] {
  const merged = new Map<string, T>()
  for (const item of [...first, ...second]) {
    merged.set(key(item), item)
  }
  return [...merged.values()]
}

function union(first: string[] | undefined, second: string[] | undefined): string[] {
  if (!first?.length) {
    return second ?? []
  }
  if (!second?.length) {
    return first
  }
  return [...new Set([...first, ...second])]
}
