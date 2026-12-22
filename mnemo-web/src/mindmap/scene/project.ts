// An untouched element comes back as the same object so memoized renderers can skip it.

import { branchWidth } from "./branch-width"
import { FREE_CONTEXT, resolveStyle, templateChain, type ResolvedStyle, type StyleContext } from "./cascade"
import { bodyOf, displayText, isRef, refKey, runsOf, type RefInfo } from "./content"
import { resolveEdgeStyle, ribbonWidths } from "./edge-cascade"
import { analyzeHierarchy, childrenIds, hiddenDescendantCount, parentLines, type Hierarchy } from "./hierarchy"
import { isAttachmentTarget, isLineShape, resolveLine, type AnchorTarget } from "./line-geometry"
import { drawnBoundsOf, type DrawnElementBox } from "./element-geometry"
import { measureNode, type Measurers } from "./measure"
import { cssColor, inkOn, washOf } from "./tokens"
import {
  edgeKind,
  elementKind,
  type ElementKind,
  type ElementStyle,
  type FrameContent,
  type MindmapDocument,
  type MindmapElement,
  type ShapeContent,
  type StyleTemplate,
  SYNC_CONFLICT_META_KEY,
} from "../model/document"
import type { Scene, SceneEdge, SceneElement } from "../model/scene"

const FREE_WIDTH = 160
const FREE_HEIGHT = 90
const FRAME_WIDTH = 320
const FRAME_HEIGHT = 220

export const FRAME_PAD = 18
export const FRAME_HEAD = 22

export type FrameMemberBox = DrawnElementBox

// The frame tool calls this before the frame exists so the stored box matches the derived one.
export function frameBox(
  members: readonly FrameMemberBox[],
): { x: number; y: number; width: number; height: number } | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const member of members) {
    const bounds = drawnBoundsOf(member)
    if (bounds.minX < minX) minX = bounds.minX
    if (bounds.minY < minY) minY = bounds.minY
    if (bounds.maxX > maxX) maxX = bounds.maxX
    if (bounds.maxY > maxY) maxY = bounds.maxY
  }
  if (!Number.isFinite(minX)) {
    return null
  }
  return {
    x: minX - FRAME_PAD,
    y: minY - FRAME_PAD - FRAME_HEAD,
    width: maxX - minX + FRAME_PAD * 2,
    height: maxY - minY + FRAME_PAD * 2 + FRAME_HEAD,
  }
}

export interface ProjectOptions {
  readonly templates: readonly StyleTemplate[]
  readonly defaultTemplateId: string
  // Callers pass it explicitly because the canvas and thumbnails need different measurers.
  readonly measurers: Measurers
  // A key that is absent has not arrived yet so the node draws its mark only.
  readonly refs?: ReadonlyMap<string, RefInfo>
}

function chainsOf(
  document: MindmapDocument,
  templates: readonly StyleTemplate[],
  defaultTemplateId: string,
): (rootId: string) => readonly StyleTemplate[] {
  const byId = new Map<string, StyleTemplate>()
  for (const template of templates) {
    byId.set(template.id, template)
  }
  const documentTemplate =
    byId.get(document.canvas?.defaultTemplateId ?? "") ?? byId.get(defaultTemplateId) ?? EMPTY_TEMPLATE

  const clusterTemplates = new Map<string, string | null>()
  for (const cluster of document.clusters ?? []) {
    clusterTemplates.set(cluster.rootId, cluster.templateId ?? null)
  }
  const chains = new Map<string, readonly StyleTemplate[]>()
  return (rootId) => {
    const cached = chains.get(rootId)
    if (cached) {
      return cached
    }
    const chain = templateChain(clusterTemplates.get(rootId), documentTemplate, byId)
    chains.set(rootId, chain)
    return chain
  }
}

export interface DrawnLook {
  readonly style: ElementStyle
  readonly lineColor?: string
}

// A copy needs this because its ink and colour depend on depth and branch.
export function drawnLookOf(
  document: MindmapDocument,
  hierarchy: Hierarchy,
  templates: readonly StyleTemplate[],
  defaultTemplateId: string,
): (id: string) => DrawnLook | undefined {
  const chainFor = chainsOf(document, templates, defaultTemplateId)
  const own = new Map<string, ElementStyle | undefined>()
  for (const element of document.elements ?? []) {
    own.set(element.id, element.style ?? undefined)
  }
  const lines = parentLines(document)
  return (id) => {
    const node = hierarchy.byId.get(id)
    if (!node) {
      return undefined
    }
    const style = resolveStyle(own.get(id), contextOf(node), chainFor(node.rootId))
    const stroke = cssColor(style.stroke) === undefined && style.branchColor ? style.branchColor : style.stroke
    const line = lines.get(id)
    const lineStyle = line ? resolveEdgeStyle(line.style, "hierarchy", document.canvas?.edgeDefaults, chainFor(node.rootId)) : null
    const lineColor = cssColor(lineStyle?.color) !== undefined ? lineStyle?.color : style.branchColor
    const ink = inkOf("node", style, undefined)
    return {
      style: {
        fill: style.fill,
        stroke,
        // An ink worked out for a hex fill would outlast a change of the fill.
        textColor: ink.startsWith("var(--paper-") ? "textPrimary" : ink,
        fontScale: style.fontScale,
        nodeShape: style.nodeShape,
        ...(style.icon ? { icon: style.icon } : {}),
      },
      ...(line && lineColor ? { lineColor } : {}),
    }
  }
}

export function projectScene(document: MindmapDocument, options: ProjectOptions): Scene {
  const hierarchy = analyzeHierarchy(document)
  const chainFor = chainsOf(document, options.templates, options.defaultTemplateId)

  const elements: SceneElement[] = []
  const frames: { element: MindmapElement; base: SceneElement }[] = []
  const lines: { element: MindmapElement; base: SceneElement }[] = []
  const drawn = new Map<string, SceneElement>()

  for (const element of document.elements ?? []) {
    const node = hierarchy.byId.get(element.id)
    // A node under a collapse is left out because layout puts it nowhere.
    if (node?.hidden) {
      continue
    }

    const projected = projectElement(element, node ? contextOf(node) : FREE_CONTEXT, node, hierarchy, chainFor, options)
    // Frames wait for a second pass because their box comes from members not yet measured.
    if (projected.kind === "frame") {
      frames.push({ element, base: projected })
      continue
    }
    // Resolve lines after every possible attachment target exists.
    if (projected.kind === "shape" && isLineShape((projected.content as ShapeContent).shape)) {
      lines.push({ element, base: projected })
      continue
    }
    elements.push(projected)
    drawn.set(projected.id, projected)
  }

  // Frames depend on resolved line bounds. Lines paint above nodes.
  const targetOf = (id: string): AnchorTarget | undefined => {
    const target = drawn.get(id)
    if (!isAttachmentTarget(target)) {
      return undefined
    }
    return { id, box: target, rotation: target.rotation }
  }
  for (const { element, base } of lines) {
    const line = resolveShapeLine(element, base, targetOf)
    elements.push(line)
    drawn.set(line.id, line)
  }

  const sized = frames.map(({ element, base }) => sizeFrame(element, base, drawn))
  for (const frame of sized) {
    drawn.set(frame.id, frame)
  }

  const edges: SceneEdge[] = []
  for (const edge of document.edges ?? []) {
    const from = drawn.get(edge.fromId)
    const to = drawn.get(edge.toId)
    if (!from || !to) {
      continue
    }

    const kind = edgeKind(edge)
    const chain = chainFor(hierarchy.byId.get(edge.fromId)?.rootId ?? edge.fromId)
    const style = resolveEdgeStyle(edge.style, kind, document.canvas?.edgeDefaults, chain)

    const taper = kind === "hierarchy" && style.widthProfile === "taper"
    const widths = taper ? ribbonWidths(from.depth, to.depth, style.thickness) : null

    edges.push({
      id: edge.id,
      fromId: edge.fromId,
      toId: edge.toId,
      kind,
      label: edge.label ?? undefined,
      routing: style.routing,
      lineStyle: style.line,
      startCap: style.startCap,
      endCap: style.endCap,
      color: cssColor(style.color) ?? (kind === "hierarchy" ? to.branchColor : undefined),
      thickness: style.thickness ?? undefined,
      fromWidth: widths?.fromWidth,
      toWidth: widths?.toWidth,
    })
  }

  return {
    id: document.id,
    // Frames come first so they paint behind the nodes they hold.
    elements: [...sized, ...elements],
    edges,
    background: document.canvas?.background ?? "dots",
  }
}

function sizeFrame(
  element: MindmapElement,
  base: SceneElement,
  drawn: ReadonlyMap<string, SceneElement>,
): SceneElement {
  const members: SceneElement[] = []
  for (const id of (base.content as FrameContent).childIds ?? []) {
    const member = drawn.get(id)
    if (member) {
      members.push(member)
    }
  }

  const box = frameBox(members)
  const count = members.length
  const target = box ?? base

  const cached = sizedFrames.get(element)
  if (
    cached &&
    cached.base === base &&
    cached.result.childCount === count &&
    cached.result.x === target.x &&
    cached.result.y === target.y &&
    cached.result.width === target.width &&
    cached.result.height === target.height
  ) {
    return cached.result
  }

  const result = box ? { ...base, ...box, childCount: count } : { ...base, childCount: count }
  sizedFrames.set(element, { base, result })
  return result
}

function resolveShapeLine(
  element: MindmapElement,
  base: SceneElement,
  targetOf: (id: string) => AnchorTarget | undefined,
): SceneElement {
  const line = resolveLine(base.content as ShapeContent, base, targetOf)

  const cached = resolvedLines.get(element)
  if (
    cached &&
    cached.base === base &&
    cached.result.line!.start.x === line.start.x &&
    cached.result.line!.start.y === line.start.y &&
    cached.result.line!.end.x === line.end.x &&
    cached.result.line!.end.y === line.end.y
  ) {
    return cached.result
  }

  const result = { ...base, line }
  resolvedLines.set(element, { base, result })
  return result
}

const EMPTY_TEMPLATE: StyleTemplate = { id: "", name: "" }

function contextOf(node: { depth: number; branch: number }): StyleContext {
  return { depth: node.depth, branchIndex: node.branch, isRoot: node.depth === 0 }
}

const NO_CHAIN: readonly StyleTemplate[] = []

// A new projected field that reads anything else has to be added here too.
interface ProjectInputs {
  readonly depth: number
  readonly branchIndex: number
  readonly isRoot: boolean
  readonly chain: readonly StyleTemplate[]
  readonly measurers: Measurers
  readonly refLabel: string | undefined
  readonly refBadge: string | undefined
  readonly refMissing: boolean | undefined
  readonly childCount: number
  readonly hiddenCount: number
}

interface Projected {
  readonly inputs: ProjectInputs
  readonly result: SceneElement
}

const projected = new WeakMap<MindmapElement, Projected>()

const sizedFrames = new WeakMap<MindmapElement, { base: SceneElement; result: SceneElement }>()

const resolvedLines = new WeakMap<MindmapElement, { base: SceneElement; result: SceneElement }>()

function sameInputs(a: ProjectInputs, b: ProjectInputs): boolean {
  if (
    a.depth !== b.depth ||
    a.branchIndex !== b.branchIndex ||
    a.isRoot !== b.isRoot ||
    a.measurers !== b.measurers ||
    a.refLabel !== b.refLabel ||
    a.refBadge !== b.refBadge ||
    a.refMissing !== b.refMissing ||
    a.childCount !== b.childCount ||
    a.hiddenCount !== b.hiddenCount ||
    a.chain.length !== b.chain.length
  ) {
    return false
  }
  for (let i = 0; i < a.chain.length; i++) {
    if (a.chain[i] !== b.chain[i]) {
      return false
    }
  }
  return true
}

function projectElement(
  element: MindmapElement,
  context: StyleContext,
  node: { id: string; depth: number; branch: number; rootId: string } | undefined,
  hierarchy: Hierarchy,
  chainFor: (rootId: string) => readonly StyleTemplate[],
  options: ProjectOptions,
): SceneElement {
  const chain = node ? chainFor(node.rootId) : NO_CHAIN
  const key = refKey(element.content)
  const ref = key ? options.refs?.get(key) : undefined

  const inputs: ProjectInputs = {
    depth: context.depth,
    branchIndex: context.branchIndex,
    isRoot: context.isRoot,
    chain,
    measurers: options.measurers,
    refLabel: ref?.label,
    refBadge: ref?.badge,
    refMissing: ref?.missing,
    childCount: node ? childrenIds(hierarchy, node.id).length : 0,
    hiddenCount: element.collapsed && node ? hiddenDescendantCount(hierarchy, node.id) : 0,
  }

  // A cache hit skips the cascade and measurement. Those are most of the cost.
  const cached = projected.get(element)
  if (cached && sameInputs(cached.inputs, inputs)) {
    return cached.result
  }

  const result = buildElement(element, context, ref, inputs, options)
  projected.set(element, { inputs, result })
  return result
}

function buildElement(
  element: MindmapElement,
  context: StyleContext,
  ref: RefInfo | undefined,
  inputs: ProjectInputs,
  options: ProjectOptions,
): SceneElement {
  const kind = elementKind(element)
  const style = resolveStyle(element.style, context, inputs.chain)

  const isRoot = context.isRoot
  const text = ref?.label ?? displayText(element.content)
  const measured = measureNode(
    {
      text,
      shape: style.nodeShape,
      fontScale: style.fontScale,
      isRoot,
      isTask: element.content.$type === "task",
      isCollapsed: element.collapsed === true,
      isRef: isRef(element.content),
      badge: ref?.badge,
      body: bodyOf(element.content),
      runs: runsOf(element.content) ?? undefined,
    },
    options.measurers,
  )

  return {
    id: element.id,
    kind,
    content: element.content,
    x: element.x ?? 0,
    y: element.y ?? 0,
    width: element.width ?? defaultWidth(kind, measured.width),
    height: element.height ?? defaultHeight(kind, measured.height),
    pinned: element.pinned,
    collapsed: element.collapsed,
    syncConflict: element.meta?.[SYNC_CONFLICT_META_KEY] ?? undefined,
    fill: cssColor(style.fill),
    stroke: cssColor(style.stroke),
    textColor: cssColor(inkOf(kind, style, element.content)),
    depth: context.depth,
    branch: context.branchIndex,
    nodeShape: style.nodeShape,
    text: {
      lines: measured.lines,
      fontSize: measured.font.size,
      fontWeight: measured.font.weight,
      lineHeight: measured.lineHeight,
      letterSpacing: measured.font.letterSpacing,
      width: measured.width,
      height: measured.height,
    },
    padding: measured.padding,
    isRoot,
    childCount: inputs.childCount,
    hiddenCount: inputs.hiddenCount,
    branchColor: cssColor(style.branchColor),
    underline: kind === "node" && style.nodeShape === "plain" ? branchWidth(context.depth) : undefined,
    icon: style.icon ?? undefined,
    refBadge: ref?.badge,
    refMissing: ref?.missing,
    rotation: rotationOf(kind, element.content),
  }
}

function rotationOf(kind: ElementKind, content: MindmapElement["content"]): number | undefined {
  if (kind !== "shape") {
    return undefined
  }
  const shape = content as ShapeContent
  if (isLineShape(shape.shape) || !shape.rotation) {
    return undefined
  }
  return shape.rotation
}

const PLAIN_INKS: ReadonlySet<string> = new Set(["textPrimary", "onAccent", "onSolid"])

function inkOf(kind: ElementKind, style: ResolvedStyle, content: MindmapElement["content"] | undefined): string {
  if (!PLAIN_INKS.has(style.textColor)) {
    return style.textColor
  }
  const carded = kind === "node" && (style.nodeShape === "card" || style.nodeShape === "pill")
  // Asked the same way the renderers ask so the ink matches the colour under it.
  const washed = style.nodeShape === "pill" && washOf(cssColor(style.stroke)) !== null
  const filledShape = kind === "shape" && !isLineShape((content as ShapeContent).shape)
  return filledShape || (carded && !washed) ? inkOn(style.fill) : "textPrimary"
}

function defaultWidth(kind: ElementKind, measured: number): number {
  if (kind === "frame") return FRAME_WIDTH
  if (kind === "image") return FREE_WIDTH
  return measured
}

function defaultHeight(kind: ElementKind, measured: number): number {
  if (kind === "frame") return FRAME_HEIGHT
  if (kind === "image") return FREE_HEIGHT
  return measured
}
