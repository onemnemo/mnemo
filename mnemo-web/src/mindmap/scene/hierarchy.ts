// Sibling order follows the edge array to match the desktop app.

import { edgeKind, elementKind, type MindmapDocument, type MindmapEdge } from "../model/document"

export interface HierarchyNode {
  readonly id: string
  readonly parentId: string | null
  readonly rootId: string
  readonly depth: number
  readonly branch: number
  readonly order: number
  readonly hidden: boolean
}

export interface Hierarchy {
  readonly byId: ReadonlyMap<string, HierarchyNode>
  readonly rootIds: readonly string[]
  readonly childrenOf: ReadonlyMap<string, readonly string[]>
}

const NO_CHILDREN: readonly string[] = []

export function analyzeHierarchy(document: MindmapDocument): Hierarchy {
  const byId = new Map<string, HierarchyNode>()
  const childrenOf = new Map<string, string[]>()
  const rootIds: string[] = []

  const nodeIds = new Set<string>()
  for (const element of document.elements ?? []) {
    if (elementKind(element) === "node") {
      nodeIds.add(element.id)
    }
  }
  if (nodeIds.size === 0) {
    return { byId, rootIds, childrenOf }
  }

  const parentOf = new Map<string, string>()
  for (const edge of document.edges ?? []) {
    if (edgeKind(edge) !== "hierarchy" || !nodeIds.has(edge.fromId) || !nodeIds.has(edge.toId)) {
      continue
    }
    // The first parent is used because a hand-edited file can hold more than one.
    if (parentOf.has(edge.toId)) {
      continue
    }
    parentOf.set(edge.toId, edge.fromId)
    const kids = childrenOf.get(edge.fromId)
    if (kids) {
      kids.push(edge.toId)
    } else {
      childrenOf.set(edge.fromId, [edge.toId])
    }
  }

  const collapsed = new Set<string>()
  for (const element of document.elements ?? []) {
    if (element.collapsed) {
      collapsed.add(element.id)
    }
  }

  for (const element of document.elements ?? []) {
    if (elementKind(element) !== "node" || parentOf.has(element.id)) {
      continue
    }

    const rootId = element.id
    rootIds.push(rootId)
    byId.set(rootId, { id: rootId, parentId: null, rootId, depth: 0, branch: -1, order: 0, hidden: false })

    // Iterative so a very deep map does not overflow the stack.
    const stack: HierarchyNode[] = [byId.get(rootId)!]
    while (stack.length > 0) {
      const node = stack.pop()!
      const kids = childrenOf.get(node.id)
      if (!kids) {
        continue
      }

      const hiddenBelow = node.hidden || collapsed.has(node.id)
      for (let i = 0; i < kids.length; i++) {
        const id = kids[i]
        // A cycle can only come from a hand-edited file so the first arrival keeps the walk finite.
        if (byId.has(id)) {
          continue
        }
        const child: HierarchyNode = {
          id,
          parentId: node.id,
          rootId,
          depth: node.depth + 1,
          branch: node.depth === 0 ? i : node.branch,
          order: i,
          hidden: hiddenBelow,
        }
        byId.set(id, child)
        stack.push(child)
      }
    }
  }

  return { byId, rootIds, childrenOf }
}

export function parentLines(document: MindmapDocument): Map<string, MindmapEdge> {
  const lines = new Map<string, MindmapEdge>()
  for (const edge of document.edges ?? []) {
    if (edgeKind(edge) === "hierarchy") lines.set(edge.toId, edge)
  }
  return lines
}

export function childrenIds(hierarchy: Hierarchy, id: string): readonly string[] {
  return hierarchy.childrenOf.get(id) ?? NO_CHILDREN
}

// Collapsed nodes keep stored coordinates so moves must include them.
export function descendantsOf(hierarchy: Hierarchy, id: string): string[] {
  const found: string[] = []
  const stack = [...childrenIds(hierarchy, id)]
  const seen = new Set<string>()
  while (stack.length > 0) {
    const current = stack.pop()!
    if (!seen.add(current)) {
      continue
    }
    found.push(current)
    stack.push(...childrenIds(hierarchy, current))
  }
  return found
}

export function hierarchyEdgesBelow(document: MindmapDocument, hierarchy: Hierarchy, id: string): string[] {
  const within = new Set([id, ...descendantsOf(hierarchy, id)])
  const found: string[] = []
  for (const edge of document.edges ?? []) {
    if (edgeKind(edge) === "hierarchy" && within.has(edge.fromId)) {
      found.push(edge.id)
    }
  }
  return found
}

export function hiddenDescendantCount(hierarchy: Hierarchy, id: string): number {
  let count = 0
  const stack = [...childrenIds(hierarchy, id)]
  const seen = new Set<string>()
  while (stack.length > 0) {
    const current = stack.pop()!
    if (!seen.add(current)) {
      continue
    }
    count++
    stack.push(...childrenIds(hierarchy, current))
  }
  return count
}

// A grandparent is always a strict ancestor so reparenting onto it cannot make a cycle.
export function grandparentOf(hierarchy: Hierarchy | null, id: string): string | null {
  const parentId = hierarchy?.byId.get(id)?.parentId
  if (!parentId) {
    return null
  }
  return hierarchy?.byId.get(parentId)?.parentId ?? null
}

// Collapsed descendants are included because they exist only in the document.
export function reachedBySelection(hierarchy: Hierarchy | null, ids: Iterable<string>): Set<string> {
  const selected = [...ids]
  const reached = new Set(selected)
  if (hierarchy) {
    for (const id of selected) {
      for (const descendant of descendantsOf(hierarchy, id)) {
        reached.add(descendant)
      }
    }
  }
  return reached
}
