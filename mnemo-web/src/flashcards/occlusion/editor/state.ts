import type { OcclusionDocument } from "../../facts/occlusion"
import { FIT_VIEW, viewFrame, type Box, type Size, type View } from "../geometry"
import type { History } from "./history"
import { NO_MARKS, type Marks } from "./marks"
import type { Point } from "./shape"

export type Tool = "select" | "pan" | "rect" | "ellipse" | "polygon"

export interface Metrics {
  box: Size
  fitted: Size
  natural: Size | null
}

export interface EditorState {
  history: History<OcclusionDocument>
  marks: Marks
  // Reaches the history only when the gesture ends.
  draft: OcclusionDocument | null
  selection: string[]
  tool: Tool
  pending: Point[] | null
  view: View
  metrics: Metrics
  hovered: string | null
  showMasks: boolean
  // Epoch counts cancels. A gesture can tell Escape hit it.
  gesture: { live: boolean; epoch: number }
}

export const EDITOR_MAX_SCALE = 16
export const EDITOR_MIN_SCALE = 0.5
export const MIN_MASK_PX = 6
export const NUDGE_PX = 1
export const NUDGE_BIG_PX = 10
export const ZOOM_FACTOR = 1.25

export const EMPTY_METRICS: Metrics = { box: { w: 0, h: 0 }, fitted: { w: 0, h: 0 }, natural: null }

export function initialState(history: History<OcclusionDocument>): EditorState {
  return {
    history,
    marks: NO_MARKS,
    draft: null,
    selection: [],
    tool: "select",
    pending: null,
    view: FIT_VIEW,
    metrics: EMPTY_METRICS,
    hovered: null,
    showMasks: false,
    gesture: { live: false, epoch: 0 },
  }
}

export function docOf(state: EditorState): OcclusionDocument {
  return state.draft ?? state.history.present
}

// A gesture that ends where it began records nothing.
export function sameDocument(a: OcclusionDocument, b: OcclusionDocument): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

export function shownSize(state: Pick<EditorState, "metrics" | "view">): Size {
  return { w: state.metrics.fitted.w * state.view.scale, h: state.metrics.fitted.h * state.view.scale }
}

export function zoomPercent(state: Pick<EditorState, "metrics" | "view">): number | null {
  const { natural, fitted } = state.metrics
  if (!natural || natural.w <= 0 || fitted.w <= 0) return null
  return Math.round(((fitted.w * state.view.scale) / natural.w) * 100)
}

export function frameOf(state: Pick<EditorState, "metrics" | "view">): Box {
  return viewFrame(state.view, state.metrics.box, state.metrics.fitted, EDITOR_MAX_SCALE, EDITOR_MIN_SCALE)
}
