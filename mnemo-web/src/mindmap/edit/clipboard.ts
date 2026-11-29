import { edgeKind, type ElementContent, type ElementStyle, type MindmapDocument, type MindmapEdge } from "../model/document"
import type { DrawnLook } from "../scene/project"
import type { LinkSpec, NodeSpec } from "../model/ops"
import { childrenIds, descendantsOf, parentLines, type Hierarchy } from "../scene/hierarchy"
import type { PlacedBox } from "./placement"

export interface Placement {
  x: number
  y: number
}

export interface Capture {
  ids: string[]
  specs: NodeSpec[]
  links: LinkSpec[]
}

export const EMPTY_CAPTURE: Capture = { ids: [], specs: [], links: [] }

const SELECTED_REF = "n"
const LINK_END_REF = "l"

export function pastedSelection(createdIds: Readonly<Record<string, string>>): string[] {
  return Object.entries(createdIds)
    .filter(([ref]) => ref.startsWith(SELECTED_REF))
    .map(([, id]) => id)
}

export function captureSelection(
  document: MindmapDocument,
  hierarchy: Hierarchy,
  ids: Iterable<string>,
  placeAt?: (id: string) => Placement | undefined,
  lookOf?: (id: string) => DrawnLook | undefined,
): Capture {
  const nodes = [...ids].filter((id) => hierarchy.byId.has(id))
  if (nodes.length === 0) {
    return EMPTY_CAPTURE
  }

  const contents = new Map<string, ElementContent>()
  const styles = new Map<string, ElementStyle>()
  const collapsed = new Set<string>()
  for (const element of document.elements ?? []) {
    contents.set(element.id, element.content)
    if (element.collapsed) {
      collapsed.add(element.id)
    }
    const style = lookOf?.(element.id)?.style ?? element.style
    if (style && Object.keys(style).length > 0) {
      styles.set(element.id, style)
    }
  }
  const lines = parentLines(document)
  const freeLines = (document.edges ?? []).filter((edge) => edgeKind(edge) === "link")

  const tops = topLevelIds(hierarchy, nodes)
  const copied = new Set<string>()
  const reach = (id: string) => {
    copied.add(id)
    childrenIds(hierarchy, id).forEach(reach)
  }
  tops.forEach(reach)
  const carried = (id: string) => copied.has(id) && contents.has(id)
  const keptLines = freeLines.filter(
    (edge) => edge.fromId !== edge.toId && carried(edge.fromId) && carried(edge.toId),
  )
  const linkEnds = new Set(keptLines.flatMap((edge) => [edge.fromId, edge.toId]))

  const selected = new Set(nodes)
  const capture: Capture = { ids: [], specs: [], links: [] }
  const given = new Map<string, string>()
  let refs = 0
  const refFor = (id: string) => {
    const prefix = selected.has(id) ? SELECTED_REF : linkEnds.has(id) ? LINK_END_REF : null
    if (prefix === null) {
      return undefined
    }
    const ref = `${prefix}${refs++}`
    given.set(id, ref)
    return ref
  }
  for (const id of tops) {
    const spec = captureSubtree(id, { contents, styles, collapsed, lines }, hierarchy, refFor, placeAt, lookOf)
    if (spec) {
      capture.ids.push(id)
      capture.specs.push(spec)
    }
  }
  for (const edge of keptLines) {
    const a = given.get(edge.fromId)
    const b = given.get(edge.toId)
    if (a && b) {
      capture.links.push({
        a,
        b,
        ...(edge.label ? { label: edge.label } : {}),
        ...(edge.style && Object.keys(edge.style).length > 0 ? { style: { ...edge.style } } : {}),
      })
    }
  }
  return capture
}

export function copyShortfall(
  hierarchy: Hierarchy,
  ids: Iterable<string>,
  captured: Capture,
  selectedEdges = 0,
): "none" | "nodes-only" | "nothing" {
  let skipped = selectedEdges > 0
  for (const id of ids) {
    if (!hierarchy.byId.has(id)) {
      skipped = true
      break
    }
  }
  if (!skipped) {
    return "none"
  }
  return captured.specs.length > 0 ? "nodes-only" : "nothing"
}

export function topLevelIds(hierarchy: Hierarchy, ids: readonly string[]): string[] {
  const within = new Set(ids)
  return ids.filter((id) => {
    let parent = hierarchy.byId.get(id)?.parentId ?? null
    while (parent) {
      if (within.has(parent)) {
        return false
      }
      parent = hierarchy.byId.get(parent)?.parentId ?? null
    }
    return true
  })
}

export function offsetPlacement(
  document: MindmapDocument,
  drawn: Iterable<{ id: string; x: number; y: number }>,
  dx: number,
  dy: number,
): (id: string) => Placement | undefined {
  const at = new Map<string, Placement>()
  for (const element of document.elements ?? []) {
    if (element.x !== undefined && element.y !== undefined) {
      at.set(element.id, { x: element.x, y: element.y })
    }
  }
  for (const element of drawn) {
    at.set(element.id, { x: element.x, y: element.y })
  }
  return (id) => {
    const found = at.get(id)
    return found ? { x: found.x + dx, y: found.y + dy } : undefined
  }
}

export function captureAnchor(specs: readonly NodeSpec[]): Placement | null {
  const xy = specs[0]?.xy
  return xy ? { x: xy[0], y: xy[1] } : null
}

export function translated(specs: readonly NodeSpec[], dx: number, dy: number): NodeSpec[] {
  return specs.map((spec) => ({
    ...spec,
    ...(spec.xy ? { xy: [spec.xy[0] + dx, spec.xy[1] + dy] as [number, number] } : {}),
    ...(spec.c ? { c: translated(spec.c, dx, dy) } : {}),
  }))
}

export function unpinned(specs: readonly NodeSpec[], tops = true): NodeSpec[] {
  return specs.map((spec) => ({
    ...spec,
    ...(tops && spec.xy ? { pin: false } : {}),
    ...(spec.c ? { c: unpinned(spec.c) } : {}),
  }))
}

export interface HeldCopy {
  specs: readonly NodeSpec[]
  links: readonly LinkSpec[]
  size: { width: number; height: number } | null
  footprint: readonly PlacedBox[]
}

let held: HeldCopy = { specs: [], links: [], size: null, footprint: [] }

export function holdCopy(copy: HeldCopy): void {
  held = copy
}

export function heldCopy(): HeldCopy {
  return held
}

export function footprintOf(
  ids: readonly string[],
  hierarchy: Hierarchy,
  boxes: ReadonlyMap<string, PlacedBox>,
): PlacedBox[] {
  const footprint: PlacedBox[] = []
  for (const id of ids) {
    for (const each of [id, ...descendantsOf(hierarchy, id)]) {
      const drawn = boxes.get(each)
      if (drawn) footprint.push(drawn)
    }
  }
  return footprint
}

interface NodeFacts {
  contents: ReadonlyMap<string, ElementContent>
  styles: ReadonlyMap<string, ElementStyle>
  collapsed: ReadonlySet<string>
  lines: ReadonlyMap<string, MindmapEdge>
}

function captureSubtree(
  id: string,
  facts: NodeFacts,
  hierarchy: Hierarchy,
  refFor: (id: string) => string | undefined,
  placeAt?: (id: string) => Placement | undefined,
  lookOf?: (id: string) => DrawnLook | undefined,
): NodeSpec | null {
  const content = facts.contents.get(id)
  if (!content) {
    return null
  }

  const spec: NodeSpec = { content }
  const ref = refFor(id)
  if (ref) {
    spec.ref = ref
  }
  const style = facts.styles.get(id)
  if (style) {
    spec.style = { ...style }
  }
  if (facts.collapsed.has(id)) {
    spec.collapsed = true
  }
  const children: NodeSpec[] = []
  for (const childId of childrenIds(hierarchy, id)) {
    const child = captureSubtree(childId, facts, hierarchy, refFor, placeAt, lookOf)
    if (child) {
      const line = facts.lines.get(childId)
      const lineColor = lookOf?.(childId)?.lineColor
      const lineStyle = { ...line?.style, ...(lineColor ? { color: lineColor } : {}) }
      if (Object.keys(lineStyle).length > 0) {
        child.edge_style = lineStyle
      }
      if (line?.label) {
        child.edge_label = line.label
      }
      children.push(child)
    }
  }
  if (children.length > 0) {
    spec.c = children
  }

  const at = placeAt?.(id)
  if (at) {
    spec.xy = [Math.round(at.x), Math.round(at.y)]
  }
  return spec
}
