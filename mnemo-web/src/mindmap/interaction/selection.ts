export type SelectionKind = "element" | "edge"

export interface SelectionRef {
  readonly kind: SelectionKind
  readonly id: string
}

export interface Selection {
  readonly elements: ReadonlySet<string>
  readonly edges: ReadonlySet<string>
  readonly primary: SelectionRef | null
}

const NO_IDS: ReadonlySet<string> = new Set()

export const EMPTY_SELECTION: Selection = { elements: NO_IDS, edges: NO_IDS, primary: null }

export function isEmpty(selection: Selection): boolean {
  return selection.elements.size === 0 && selection.edges.size === 0
}

export function selectionSize(selection: Selection): number {
  return selection.elements.size + selection.edges.size
}

export function isSelected(selection: Selection, kind: SelectionKind, id: string): boolean {
  return setFor(selection, kind).has(id)
}

export function selectOnly(kind: SelectionKind, id: string): Selection {
  const ids: ReadonlySet<string> = new Set([id])
  return kind === "element"
    ? { elements: ids, edges: NO_IDS, primary: { kind, id } }
    : { elements: NO_IDS, edges: ids, primary: { kind, id } }
}

export function selectElements(ids: Iterable<string>): Selection {
  const elements = new Set(ids)
  return { elements, edges: NO_IDS, primary: lastOf(elements, "element") }
}

export function toggle(selection: Selection, kind: SelectionKind, id: string): Selection {
  const next = new Set(setFor(selection, kind))
  const removing = next.delete(id)
  if (!removing) {
    next.add(id)
  }

  const merged: Selection =
    kind === "element"
      ? { elements: next, edges: selection.edges, primary: selection.primary }
      : { elements: selection.elements, edges: next, primary: selection.primary }

  if (!removing) {
    return { ...merged, primary: { kind, id } }
  }
  return merged.primary?.id === id && merged.primary.kind === kind
    ? { ...merged, primary: fallbackPrimary(merged) }
    : merged
}

export function addElements(selection: Selection, ids: Iterable<string>): Selection {
  const elements = new Set(selection.elements)
  let last: string | null = null
  for (const id of ids) {
    elements.add(id)
    last = id
  }
  return {
    elements,
    edges: selection.edges,
    primary: last ? { kind: "element", id: last } : selection.primary,
  }
}

export function removeElements(selection: Selection, ids: Iterable<string>): Selection {
  const elements = new Set(selection.elements)
  let changed = false
  for (const id of ids) {
    changed = elements.delete(id) || changed
  }
  if (!changed) {
    return selection
  }

  const next: Selection = { elements, edges: selection.edges, primary: selection.primary }
  const primaryLives =
    next.primary != null && setFor(next, next.primary.kind).has(next.primary.id)
  return primaryLives ? next : { ...next, primary: fallbackPrimary(next) }
}

export function retain(
  selection: Selection,
  hasElement: (id: string) => boolean,
  hasEdge: (id: string) => boolean,
): Selection {
  const elements = filterSet(selection.elements, hasElement)
  const edges = filterSet(selection.edges, hasEdge)
  if (elements === selection.elements && edges === selection.edges) {
    return selection
  }

  const kept: Selection = { elements, edges, primary: selection.primary }
  const primaryLives =
    selection.primary != null && setFor(kept, selection.primary.kind).has(selection.primary.id)
  return primaryLives ? kept : { ...kept, primary: fallbackPrimary(kept) }
}

function setFor(selection: Selection, kind: SelectionKind): ReadonlySet<string> {
  return kind === "element" ? selection.elements : selection.edges
}

function fallbackPrimary(selection: Selection): SelectionRef | null {
  return lastOf(selection.elements, "element") ?? lastOf(selection.edges, "edge")
}

function lastOf(ids: ReadonlySet<string>, kind: SelectionKind): SelectionRef | null {
  let last: string | null = null
  for (const id of ids) {
    last = id
  }
  return last === null ? null : { kind, id: last }
}

function filterSet(ids: ReadonlySet<string>, keep: (id: string) => boolean): ReadonlySet<string> {
  let dropped = false
  const next = new Set<string>()
  for (const id of ids) {
    if (keep(id)) {
      next.add(id)
    } else {
      dropped = true
    }
  }
  return dropped ? next : ids
}
