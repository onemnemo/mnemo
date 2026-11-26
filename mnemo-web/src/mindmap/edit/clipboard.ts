/**
 * Taking a piece of a map away with you, and putting it down again.
 *
 * A copy is a spec rather than a list of ids. The add op already knows how to plant a nested subtree
 * and hand back the ids it made, so a paste of a forty-node branch is one op and one undo step, and
 * nothing has to walk the tree a second time on the way back in. No id crosses over, which is what
 * makes a paste a copy and not a second name for the same node.
 *
 * A spec holds content, position, style, collapsed state and a ref for each selected node, and the
 * style and label of the line to each copied child. Link lines between two copied nodes travel beside the specs, naming
 * their ends by ref, because the add op is the only place those nodes have a name before they exist.
 */

import { edgeKind, type ElementContent, type ElementStyle, type MindmapDocument, type MindmapEdge } from "../model/document"
import type { DrawnLook } from "../scene/project"
import type { LinkSpec, NodeSpec } from "../model/ops"
import { childrenIds, type Hierarchy } from "../scene/hierarchy"
import type { PlacedBox } from "./placement"

export interface Placement {
  x: number
  y: number
}

/** A capture, and the nodes it was taken from, so a cut removes exactly what it carried off. */
export interface Capture {
  ids: string[]
  specs: NodeSpec[]
  links: LinkSpec[]
}

const NOTHING: Capture = { ids: [], specs: [], links: [] }

/** Refs on selected nodes start with this. The others name only the end of a copied link line. */
const SELECTED_REF = "n"
const LINK_END_REF = "l"

/** The ids a paste made for the nodes that were selected when the copy was taken. */
export function pastedSelection(createdIds: Readonly<Record<string, string>>): string[] {
  return Object.entries(createdIds)
    .filter(([ref]) => ref.startsWith(SELECTED_REF))
    .map(([, id]) => id)
}

/**
 * Everything worth copying out of a selection.
 *
 * Only nodes: a shape, a caption or a frame has no place in a spec, since `add` builds nodes and
 * nothing else. And only the ones nothing else selected already holds, because a subtree brings its
 * children along; without that, selecting a branch and its child would plant the child twice.
 *
 * `placeAt` puts each node where it says. Left out, the copy has no coordinates at all, and since
 * layout here is freeform until an arrange is asked for, that means the whole thing lands on the
 * origin in a heap. So every caller passes one: a duplicate offsets from the original, and a copy
 * records where it was so a later paste can move it somewhere as a piece.
 *
 * `lookOf` gives each node the style it is drawn with and the colour of the line into it. Without it
 * a node and its line keep only what is stored on them, and whatever the template or the branch gave
 * them is worked out again where they land.
 */
export function captureSelection(
  document: MindmapDocument,
  hierarchy: Hierarchy,
  ids: Iterable<string>,
  placeAt?: (id: string) => Placement | undefined,
  lookOf?: (id: string) => DrawnLook | undefined,
): Capture {
  const nodes = [...ids].filter((id) => hierarchy.byId.has(id))
  if (nodes.length === 0) {
    return NOTHING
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
  // The line into each node, keyed by the node. A tree node has at most one.
  const lines = new Map<string, MindmapEdge>()
  const freeLines: MindmapEdge[] = []
  for (const edge of document.edges ?? []) {
    if (edgeKind(edge) === "hierarchy") {
      lines.set(edge.toId, edge)
    } else if (edgeKind(edge) === "link") {
      freeLines.push(edge)
    }
  }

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

/**
 * What a copy of this selection says about the part it leaves behind: nothing when every selected
 * element is a node and no line is selected, "nodes-only" when some came along, and "nothing" when
 * none could.
 */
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

/** The ones with no selected ancestor above them, in the order they were given. */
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

/**
 * Where each node of a duplicate lands, a fixed step from where its original is drawn.
 *
 * Drawn position first and stored position second, because an unpinned node's stored coordinates are
 * whatever the last layout left there and the copy has to appear beside what is on screen. A node
 * inside a collapsed branch is drawn nowhere at all, so for those the stored pair is the only answer
 * there is, and it is the right one: they are invisible either way and the next expand lays them out.
 */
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

/**
 * Where the first copied node was, or null when it was not placed.
 *
 * A paste puts this node on the spot it was given and moves the rest with it. Its children can sit to
 * the left of it or above it, so lining up the corner of the whole copy instead would put the node
 * itself somewhere else, sometimes on top of its new parent.
 */
export function captureAnchor(specs: readonly NodeSpec[]): Placement | null {
  const xy = specs[0]?.xy
  return xy ? { x: xy[0], y: xy[1] } : null
}

/**
 * The same copy, moved.
 *
 * As one piece, so a pasted branch arrives looking like the branch it was taken from rather than as a
 * fan the layout has to be asked to sort out.
 */
export function translated(specs: readonly NodeSpec[], dx: number, dy: number): NodeSpec[] {
  return specs.map((spec) => ({
    ...spec,
    ...(spec.xy ? { xy: [spec.xy[0] + dx, spec.xy[1] + dy] as [number, number] } : {}),
    ...(spec.c ? { c: translated(spec.c, dx, dy) } : {}),
  }))
}

/**
 * The same copy, with the app's guesses at position marked as guesses.
 *
 * The coordinates inside a copy are the shape it was taken from rather than a spot anyone pointed at,
 * so an arrange should be free to flow them. Whether that goes for the tops as well is the caller's to
 * say: a branch put into a tree belongs to that tree, but one put down on open canvas is a cluster of
 * its own, and where it landed is the whole of what was chosen about it.
 */
export function unpinned(specs: readonly NodeSpec[], tops = true): NodeSpec[] {
  return specs.map((spec) => ({
    ...spec,
    ...(tops && spec.xy ? { pin: false } : {}),
    ...(spec.c ? { c: unpinned(spec.c) } : {}),
  }))
}

/* -------------------------------------------------------------------------- */
/* What is being held                                                         */
/* -------------------------------------------------------------------------- */

let held: readonly NodeSpec[] = []
let heldLinks: readonly LinkSpec[] = []
let heldBox: { width: number; height: number } | null = null
let heldBoxes: readonly PlacedBox[] = []

/**
 * The last copy, kept for the session.
 *
 * Outside React, so a copy survives leaving the map: taking a branch out of one map and putting it
 * into another is the reason to have a clipboard at all, and a copy that emptied itself on the way
 * between them would only ever work within one document. Not the system clipboard, because a subtree
 * is not text and the shape of it would not survive the trip.
 *
 * `size` is the drawn size of the first copied node, so a paste can line it up beside a parent on
 * either side and centre it on the pointer. `footprint` is where each copied node was drawn, in the
 * frame of the copy's own coordinates, so a paste can tell what it would land on.
 */
export function holdCopy(
  copy: { specs: readonly NodeSpec[]; links: readonly LinkSpec[] },
  size?: { width: number; height: number },
  footprint: readonly PlacedBox[] = [],
): void {
  held = copy.specs
  heldLinks = copy.links
  heldBox = size ?? null
  heldBoxes = footprint
}

export function heldFootprint(): readonly PlacedBox[] {
  return heldBoxes
}

export function heldCopy(): { specs: readonly NodeSpec[]; links: readonly LinkSpec[] } {
  return { specs: held, links: heldLinks }
}

export function heldSize(): { width: number; height: number } | null {
  return heldBox
}

/** What a capture reads about each node, looked up once for the whole document. */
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
