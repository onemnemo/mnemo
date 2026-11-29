import type {
  ClusterSettings,
  MindmapCanvasOptions,
  MindmapDocument,
  MindmapEdge,
  MindmapElement,
} from "./document"

export interface MindmapRestorePlacement {
  id: string
  afterId?: string | null
}

export interface MindmapRestoreDelta {
  elements?: MindmapElement[]
  edges?: MindmapEdge[]
  clusters?: ClusterSettings[]
  removeElementIds?: string[]
  removeEdgeIds?: string[]
  removeClusterRootIds?: string[]
  elementPlacements?: MindmapRestorePlacement[]
  edgePlacements?: MindmapRestorePlacement[]
  canvas?: MindmapCanvasOptions
  title?: string
}

export interface MindmapDocumentOrder {
  elements: string[]
  edges: string[]
}

export function isEmptyDelta(delta: MindmapRestoreDelta): boolean {
  return (
    !delta.elements?.length &&
    !delta.edges?.length &&
    !delta.clusters?.length &&
    !delta.removeElementIds?.length &&
    !delta.removeEdgeIds?.length &&
    !delta.removeClusterRootIds?.length &&
    !delta.canvas &&
    delta.title == null
  )
}

export function applyDelta(
  document: MindmapDocument,
  delta: MindmapRestoreDelta,
  revision: number,
  order?: MindmapDocumentOrder,
): MindmapDocument {
  const elements = upsert(document.elements ?? [], delta.elements ?? [], delta.removeElementIds ?? [])
  const edges = upsert(document.edges ?? [], delta.edges ?? [], delta.removeEdgeIds ?? [])

  const dropped = new Set(delta.removeClusterRootIds ?? [])
  const kept = dropped.size ? (document.clusters ?? []).filter((c) => !dropped.has(c.rootId)) : document.clusters
  const clusters = delta.clusters?.length ? upsertBy(kept ?? [], delta.clusters, (c) => c.rootId) : kept

  return {
    ...document,
    revision,
    elements: order ? sortTo(elements, order.elements) : elements,
    edges: order ? sortTo(edges, order.edges) : edges,
    clusters,
    canvas: delta.canvas ?? document.canvas,
    // Checked against null. An empty title is a real title.
    title: delta.title ?? document.title,
  }
}

function upsert<T extends { id: string }>(current: T[], changed: T[], removed: string[]): T[] {
  if (!changed.length && !removed.length) {
    return current
  }

  const drop = new Set(removed)
  const incoming = new Map(changed.map((item) => [item.id, item]))
  const next: T[] = []

  for (const item of current) {
    if (drop.has(item.id)) {
      continue
    }
    const replacement = incoming.get(item.id)
    if (replacement) {
      incoming.delete(item.id)
      next.push(replacement)
    } else {
      next.push(item)
    }
  }

  for (const item of changed) {
    if (incoming.has(item.id)) {
      next.push(item)
    }
  }

  return next
}

function upsertBy<T>(current: T[], changed: T[], key: (item: T) => string): T[] {
  const incoming = new Map(changed.map((item) => [key(item), item]))
  const next = current.map((item) => {
    const replacement = incoming.get(key(item))
    if (!replacement) {
      return item
    }
    incoming.delete(key(item))
    return replacement
  })
  return [...next, ...incoming.values()]
}

function sortTo<T extends { id: string }>(items: T[], ids: string[]): T[] {
  if (items.length === ids.length && items.every((item, i) => item.id === ids[i])) {
    return items
  }

  const byId = new Map(items.map((item) => [item.id, item]))
  const next: T[] = []

  for (const id of ids) {
    const item = byId.get(id)
    if (item) {
      byId.delete(id)
      next.push(item)
    }
  }

  for (const item of items) {
    if (byId.has(item.id)) {
      next.push(item)
    }
  }

  return next
}
