import type { MindmapDocumentOrder, MindmapRestoreDelta } from "./delta"

export interface LiveRevisionState {
  inFlight: number
  known: number
}

export interface MindmapChangedNotice {
  mapId: string
  revision: number
  baseRevision?: number
  kind: "created" | "edited" | "renamed" | "deleted"
  undo?: MindmapRestoreDelta | null
  redo?: MindmapRestoreDelta | null
  order?: MindmapDocumentOrder | null
}

export function initialLiveRevision(revision: number): LiveRevisionState {
  return { inFlight: 0, known: revision }
}

export function beginWrite(state: LiveRevisionState): LiveRevisionState {
  return { ...state, inFlight: state.inFlight + 1 }
}

export function endWrite(state: LiveRevisionState, revision: number): LiveRevisionState {
  return {
    inFlight: Math.max(0, state.inFlight - 1),
    known: Math.max(state.known, revision),
  }
}

export function adoptRevision(state: LiveRevisionState, revision: number): LiveRevisionState {
  return { ...state, known: Math.max(state.known, revision) }
}

export type LiveRevisionAction = "ignore" | "fold" | "reload" | "closed"

export function classify(
  state: LiveRevisionState,
  notice: MindmapChangedNotice,
  openMapId: string,
): LiveRevisionAction {
  if (notice.mapId !== openMapId) {
    return "ignore"
  }
  if (notice.kind === "deleted") {
    return "closed"
  }
  if (notice.revision <= state.known) {
    return "ignore"
  }
  if (state.inFlight > 0) {
    return notice.revision === state.known + 1 ? "ignore" : "reload"
  }
  return foldable(state, notice) ? "fold" : "reload"
}

function foldable(state: LiveRevisionState, notice: MindmapChangedNotice): boolean {
  return (
    notice.baseRevision === state.known &&
    notice.undo != null &&
    notice.redo != null &&
    notice.order != null
  )
}
