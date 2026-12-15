// The storage serializer omits default values. Read a missing field as its default.

import type { ImageCrop } from "@/components/ui/image-editor/geometry"
import type { InlineSpan } from "@/notes/model/types"

export type ElementKind = "node" | "shape" | "text" | "image" | "frame"

export type EdgeKind = "hierarchy" | "link"

export type ElementContent =
  | TextContent
  | TaskContent
  | CodeContent
  | MathContent
  | LinkContent
  | NoteContent
  | FlashcardContent
  | ImageContent
  | ShapeContent
  | FreeTextContent
  | CanvasImageContent
  | FrameContent
  | UnknownContent

export interface TextContent {
  $type: "text"
  text?: string
  runs?: InlineSpan[]
}

export interface TaskContent {
  $type: "task"
  text?: string
  runs?: InlineSpan[]
  done?: boolean
  due?: string | null
}

export interface CodeContent {
  $type: "code"
  language?: string
  source?: string
}

/** Retired. The type stays so an old stored math row still draws. */
export interface MathContent {
  $type: "math"
  latex?: string
}

export interface LinkContent {
  $type: "link"
  url: string
  title?: string | null
}

export interface NoteContent {
  $type: "note"
  noteId: string
  blockId?: string | null
}

export interface FlashcardContent {
  $type: "flashcard"
  deckId: string
  cardId?: string | null
}

export interface ImageContent {
  $type: "image"
  assetId: string
  caption?: string | null
}

export type ShapeType =
  | "rectangle"
  | "ellipse"
  | "diamond"
  | "hexagon"
  | "parallelogram"
  | "line"
  | "arrow"
  | "blob"

export interface StoredPoint {
  x?: number
  y?: number
}

export type AnchorSide = "top" | "right" | "bottom" | "left"

export interface LineAttachment {
  elementId: string
  side?: AnchorSide
}

export interface LineGeometry {
  start?: StoredPoint | null
  end?: StoredPoint | null
  bend?: StoredPoint | null
  startAt?: LineAttachment | null
  endAt?: LineAttachment | null
}

export interface ShapeContent {
  $type: "shape"
  shape?: ShapeType
  text?: string | null
  runs?: InlineSpan[]
  rotation?: number
  line?: LineGeometry | null
  startCap?: ArrowCap | null
  endCap?: ArrowCap | null
  thickness?: number | null
}

export function pointOf(point: StoredPoint | null | undefined): { x: number; y: number } {
  return { x: point?.x ?? 0, y: point?.y ?? 0 }
}

export interface FreeTextContent {
  $type: "freeText"
  text?: string
  runs?: InlineSpan[]
}

export interface CanvasImageContent {
  $type: "canvasImage"
  assetId: string
  crop?: ImageCrop
}

export interface FrameContent {
  $type: "frame"
  title?: string
  childIds?: string[]
}

export interface UnknownContent {
  $type: string
  [key: string]: unknown
}

export type FontScale = "s" | "m" | "l" | "xl"

export type NodeShape = "card" | "pill" | "plain" | "outline"

export interface ElementStyle {
  fill?: string | null
  stroke?: string | null
  textColor?: string | null
  fontScale?: FontScale | null
  nodeShape?: NodeShape | null
  icon?: string | null
}

export type LineStyle = "solid" | "dashed" | "dotted" | "double"

export type EdgeRouting = "curve" | "straight" | "orthogonal"

export type ArrowCap = "none" | "arrow" | "dot"

export type EdgeWidthProfile = "uniform" | "taper"

export interface EdgeStyle {
  line?: LineStyle | null
  widthProfile?: EdgeWidthProfile | null
  routing?: EdgeRouting | null
  startCap?: ArrowCap | null
  endCap?: ArrowCap | null
  color?: string | null
  thickness?: number | null
}


/** The element meta key sync sets when two devices changed its text at once. Matches `MindmapElement.SyncConflictMetaKey`. */
export const SYNC_CONFLICT_META_KEY = "sync.conflict"

export interface MindmapElement {
  id: string
  kind?: ElementKind
  content: ElementContent
  x?: number
  y?: number
  width?: number | null
  height?: number | null
  pinned?: boolean
  collapsed?: boolean
  style?: ElementStyle | null
  meta?: Record<string, string> | null
}

export interface MindmapEdge {
  id: string
  fromId: string
  toId: string
  kind?: EdgeKind
  label?: string | null
  style?: EdgeStyle | null
}

export interface LayoutOptions {
  nodeSpacing?: number | null
  rankSpacing?: number | null
  edgeLength?: number | null
}

export interface ClusterSettings {
  rootId: string
  layoutAlgorithm?: string
  options?: LayoutOptions | null
  templateId?: string | null
}

export type CanvasBackground = "dots" | "grid" | "plain"

export interface MindmapCanvasOptions {
  background?: CanvasBackground
  defaultTemplateId?: string | null
  edgeDefaults?: EdgeStyle | null
}

export interface MindmapDocument {
  schemaVersion?: number
  id: string
  title?: string
  revision?: number
  elements?: MindmapElement[]
  edges?: MindmapEdge[]
  clusters?: ClusterSettings[]
  canvas?: MindmapCanvasOptions
  createdAt?: string
  modifiedAt?: string
}

export interface MindmapDocumentSummary {
  id: string
  title: string
  revision?: number
  modifiedAt?: string
  folderId?: string | null
  isFavorite?: boolean
}

export interface MindmapLibraryEntry {
  document: MindmapDocument
  folderId?: string | null
  linkedDeckIds?: string[]
  isFavorite?: boolean
}

export type BranchColorMode = "none" | "byBranch"

export interface DepthRule {
  minDepth?: number
  maxDepth?: number | null
  style: ElementStyle
}

export interface StyleTemplate {
  id: string
  name: string
  rootStyle?: ElementStyle | null
  depthRules?: DepthRule[]
  branchColors?: BranchColorMode
  edgeDefaults?: EdgeStyle | null
  layoutDefaults?: LayoutOptions | null
}

export const LAYOUT_ALGORITHMS = ["balanced", "treeRight", "treeDown", "radial", "timeline", "free"] as const

export type LayoutAlgorithm = (typeof LAYOUT_ALGORITHMS)[number]

export function contentText(content: ElementContent): string | null {
  switch (content.$type) {
    case "text":
    case "task":
    case "freeText":
      return (content as { text?: string }).text ?? ""
    case "code":
      return (content as CodeContent).source ?? ""
    case "math":
      return (content as MathContent).latex ?? ""
    case "link":
      return (content as LinkContent).title ?? ""
    case "shape":
      return (content as ShapeContent).text ?? ""
    case "frame":
      return (content as FrameContent).title ?? ""
    default:
      return null
  }
}

export function elementKind(element: MindmapElement): ElementKind {
  return element.kind ?? "node"
}

export function edgeKind(edge: MindmapEdge): EdgeKind {
  return edge.kind ?? "hierarchy"
}
