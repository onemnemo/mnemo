import type {
  ArrowCap,
  CanvasBackground,
  EdgeKind,
  ElementContent,
  ElementKind,
  LineAttachment,
  LineStyle,
  EdgeRouting,
  NodeShape,
} from "./document"
import { drawnBoundsOf } from "../scene/element-geometry"

export type { ArrowCap, CanvasBackground, EdgeKind, ElementContent, ElementKind, LineStyle, EdgeRouting, NodeShape }

export interface Viewport {
  readonly x: number
  readonly y: number
  readonly zoom: number
}

export interface Point {
  readonly x: number
  readonly y: number
}

export interface SceneLine {
  readonly start: Point
  readonly end: Point
  readonly bend: Point | null
  readonly startAt: LineAttachment | null
  readonly endAt: LineAttachment | null
  readonly startCap: ArrowCap
  readonly endCap: ArrowCap
  readonly thickness: number
  readonly extent: Bounds
}

export interface MeasuredText {
  readonly lines: readonly string[]
  readonly fontSize: number
  readonly fontWeight: number
  readonly lineHeight: number
  readonly letterSpacing: string
  readonly width?: number
  readonly height?: number
}

export interface SceneElement {
  readonly id: string
  readonly kind: ElementKind
  readonly content: ElementContent
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly pinned?: boolean
  readonly collapsed?: boolean
  /** The text another device wrote at the same time as the one shown. Set when sync kept both. */
  readonly syncConflict?: string
  readonly fill?: string
  readonly stroke?: string
  readonly textColor?: string
  readonly depth: number
  readonly branch: number
  readonly nodeShape: NodeShape
  readonly text: MeasuredText
  readonly padding: { readonly x: number; readonly y: number }
  readonly isRoot: boolean
  readonly childCount: number
  readonly hiddenCount: number
  readonly branchColor?: string
  readonly underline?: number
  readonly icon?: string
  readonly refBadge?: string
  readonly refMissing?: boolean
  readonly rotation?: number
  readonly line?: SceneLine
}

export interface SceneEdge {
  readonly id: string
  readonly fromId: string
  readonly toId: string
  readonly kind: EdgeKind
  readonly label?: string
  readonly routing?: EdgeRouting
  readonly lineStyle?: LineStyle
  readonly thickness?: number
  readonly color?: string
  readonly startCap?: ArrowCap
  readonly endCap?: ArrowCap
  readonly fromWidth?: number
  readonly toWidth?: number
}

export interface Scene {
  readonly id: string
  readonly elements: readonly SceneElement[]
  readonly edges: readonly SceneEdge[]
  readonly background: CanvasBackground
}

export interface Bounds {
  readonly minX: number
  readonly minY: number
  readonly maxX: number
  readonly maxY: number
}

export function boundsOf(elements: readonly SceneElement[]): Bounds {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const e of elements) {
    const bounds = drawnBoundsOf(e)
    if (bounds.minX < minX) minX = bounds.minX
    if (bounds.minY < minY) minY = bounds.minY
    if (bounds.maxX > maxX) maxX = bounds.maxX
    if (bounds.maxY > maxY) maxY = bounds.maxY
  }
  return { minX, minY, maxX, maxY }
}

// Floor 0.02. A five thousand node tree needs about 0.007 to fit.
export const MIN_SCALE = 0.02
export const MAX_SCALE = 5.0

export function fitZoom(
  bounds: Bounds,
  viewportWidth: number,
  viewportHeight: number,
  margin = 0.05,
): { zoom: number; clampedToFloor: boolean } {
  const w = bounds.maxX - bounds.minX
  const h = bounds.maxY - bounds.minY
  if (!(w > 0) || !(h > 0)) {
    return { zoom: 1, clampedToFloor: false }
  }

  const raw = Math.min((viewportWidth * (1 - margin)) / w, (viewportHeight * (1 - margin)) / h, 1)
  return {
    zoom: Math.min(MAX_SCALE, Math.max(MIN_SCALE, raw)),
    clampedToFloor: raw < MIN_SCALE,
  }
}
