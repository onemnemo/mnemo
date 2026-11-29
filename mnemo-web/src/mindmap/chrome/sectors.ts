import { BRANCH_COUNT } from "../scene/tokens"
import type { LayoutAlgorithm, NodeShape, ShapeType } from "../model/document"
import { ALIGNS, DISTRIBUTES, LAYOUT_KEY, SHAPES } from "./choices"
import type { RingHit } from "./radial"
import { GROUPS } from "./toolbar/groups"

export type RingGlyph =
  | { readonly kind: "icon"; readonly name: string }
  | { readonly kind: "shape"; readonly shape: ShapeType }
  | { readonly kind: "node"; readonly shape: NodeShape }
  | { readonly kind: "layout"; readonly algorithm: LayoutAlgorithm }
  | { readonly kind: "swatch"; readonly index: number }

export interface RingItem {
  readonly id: string
  readonly nameKey: string
  readonly glyph: RingGlyph
  readonly action?: string
}

export interface RingSector extends RingItem {
  readonly labelKey: string
  readonly sub?: readonly RingItem[]
}

export type RingContext = "canvas" | "element"

const icon = (name: string): RingGlyph => ({ kind: "icon", name })

export const ON_CANVAS: readonly RingSector[] = [
  { id: "node", labelKey: "RadialNode", nameKey: "AddNode", glyph: icon("square-plus"), action: "mindmap.new-node" },
  {
    id: "shape",
    labelKey: "ToolShape",
    nameKey: "ToolShape",
    glyph: icon("shapes"),
    // Shared with the toolbar. The flyout and the ring offer the same shapes.
    sub: GROUPS.shape.options.map((option) => ({
      id: `shape:${option.id}`,
      nameKey: option.label,
      glyph: { kind: "shape", shape: option.id as ShapeType },
    })),
  },
  { id: "text", labelKey: "NewText", nameKey: "AddText", glyph: icon("type"), action: "mindmap.new-text" },
  {
    id: "insert",
    labelKey: "RadialInsert",
    nameKey: "RadialInsert",
    glyph: icon("layers"),
    sub: [
      { id: "note-link", nameKey: "RadialLinkToNote", glyph: icon("link") },
      { id: "deck-link", nameKey: "RadialLinkToDeck", glyph: icon("square-stack") },
      { id: "equation", nameKey: "RadialEquation", glyph: icon("sigma") },
    ],
  },
  { id: "image", labelKey: "RadialImage", nameKey: "ToolImage", glyph: icon("image"), action: "mindmap.new-image" },
  { id: "frame", labelKey: "NewFrame", nameKey: "ToolFrame", glyph: icon("frame"), action: "mindmap.new-frame" },
  {
    id: "layout",
    labelKey: "Layout",
    nameKey: "Layout",
    glyph: icon("network"),
    sub: [
      ...(["balanced", "treeRight", "treeDown", "radial"] as const).map(
        (algorithm): RingItem => ({ id: `layout:${algorithm}`, nameKey: LAYOUT_KEY[algorithm], glyph: { kind: "layout", algorithm } }),
      ),
      { id: "arrange", nameKey: "RadialTidyUp", glyph: icon("wand-sparkles") },
    ],
  },
  {
    id: "view",
    labelKey: "View",
    nameKey: "View",
    glyph: icon("eye"),
    sub: [
      { id: "fit", nameKey: "FitToScreen", glyph: icon("maximize"), action: "mindmap.recenter" },
      { id: "actual-size", nameKey: "RadialActualSize", glyph: icon("scan") },
      { id: "minimap", nameKey: "Minimap", glyph: icon("map") },
    ],
  },
]

export interface ElementRingState {
  readonly collapsed: boolean
  readonly pinned: boolean
}

function elementSectors({ collapsed, pinned }: ElementRingState): readonly RingSector[] {
  return [
    {
      id: "color",
      labelKey: "Color",
      nameKey: "BranchColor",
      glyph: icon("palette"),
      sub: Array.from({ length: BRANCH_COUNT }, (_, index) => ({
        id: `color:${index}`,
        nameKey: "Color",
        glyph: { kind: "swatch", index } as const,
      })),
    },
    {
      id: "node-shape",
      labelKey: "Shape",
      nameKey: "RadialNodeShape",
      glyph: icon("rectangle-horizontal"),
      sub: SHAPES.map((entry) => ({ id: `node-shape:${entry.value}`, nameKey: entry.key, glyph: { kind: "node", shape: entry.value } })),
    },
    { id: "connect", labelKey: "Connect", nameKey: "Connect", glyph: icon("spline"), action: "mindmap.connect" },
    {
      id: "link",
      labelKey: "RadialLink",
      nameKey: "RadialLink",
      glyph: icon("link"),
      sub: [
        { id: "link:note", nameKey: "RadialLinkANote", glyph: icon("link") },
        { id: "link:flashcard", nameKey: "RadialLinkADeck", glyph: icon("square-stack") },
      ],
    },
    {
      id: "collapse",
      labelKey: collapsed ? "RadialExpand" : "RadialCollapse",
      nameKey: collapsed ? "ExpandBranch" : "CollapseBranch",
      glyph: icon(collapsed ? "chevrons-up-down" : "chevrons-down-up"),
    },
    { id: "group", labelKey: "NewFrame", nameKey: "RadialGroupInFrame", glyph: icon("frame") },
    {
      id: "align",
      labelKey: "Align",
      nameKey: "Align",
      glyph: icon("common/align-start-vertical"),
      sub: [...ALIGNS, ...DISTRIBUTES].map((entry) => ({ id: `align:${entry.op}`, nameKey: entry.key, glyph: icon(entry.icon) })),
    },
    { id: "pin", labelKey: pinned ? "Unpin" : "Pin", nameKey: pinned ? "Unpin" : "Pin", glyph: icon("pin") },
  ]
}

const ELEMENT_RINGS = new Map<string, readonly RingSector[]>()

export function onElements(state: ElementRingState): readonly RingSector[] {
  const key = `${state.collapsed}:${state.pinned}`
  let ring = ELEMENT_RINGS.get(key)
  if (!ring) {
    ring = elementSectors(state)
    ELEMENT_RINGS.set(key, ring)
  }
  return ring
}

export function pickOf(
  sectors: readonly RingSector[],
  hit: RingHit,
  inert: ReadonlySet<string>,
  remembered: (sectorId: string) => string | null,
): string | null {
  const sector = hit.hot === null ? undefined : sectors[hit.hot]
  if (!sector || inert.has(sector.id)) {
    return null
  }
  const picked = hit.sub !== null ? (sector.sub?.[hit.sub]?.id ?? null) : sector.sub ? remembered(sector.id) : sector.id
  return picked !== null && inert.has(picked) ? null : picked
}

export function splitPick(picked: string): [id: string, value: string] {
  const colon = picked.indexOf(":")
  return colon < 0 ? [picked, ""] : [picked.slice(0, colon), picked.slice(colon + 1)]
}
