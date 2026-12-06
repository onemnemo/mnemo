/** Which rows are ticked, as pure functions over a set of row ids. Each returns the same set when nothing changed. */

export function toggleId(selection: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(selection)
  if (!next.delete(id)) next.add(id)
  return next
}

/**
 * Ticks every row from the anchor to the row, both ends included, in the order the rows are shown.
 * With no anchor in that order the row alone is toggled.
 */
export function extendRange(selection: ReadonlySet<string>, order: readonly string[], anchor: string | null, id: string): ReadonlySet<string> {
  const from = anchor === null ? -1 : order.indexOf(anchor)
  const to = order.indexOf(id)
  if (from === -1 || to === -1) return toggleId(selection, id)
  const next = new Set(selection)
  for (let index = Math.min(from, to); index <= Math.max(from, to); index++) next.add(order[index])
  return next
}

/** The selection without the rows that are no longer shown. */
export function pruneSelection(selection: ReadonlySet<string>, shown: ReadonlySet<string>): ReadonlySet<string> {
  if (selection.size === 0) return selection
  const kept = [...selection].filter((id) => shown.has(id))
  return kept.length === selection.size ? selection : new Set(kept)
}

/** The state of the header box over the rows shown. */
export function headerState(selection: ReadonlySet<string>, ids: readonly string[]): boolean | "indeterminate" {
  if (ids.length === 0) return false
  let ticked = 0
  for (const id of ids) if (selection.has(id)) ticked += 1
  return ticked === 0 ? false : ticked === ids.length ? true : "indeterminate"
}

/** Ticks every shown row, or clears them when all are ticked already. */
export function toggleAll(selection: ReadonlySet<string>, ids: readonly string[]): ReadonlySet<string> {
  if (headerState(selection, ids) === true) {
    const next = new Set(selection)
    for (const id of ids) next.delete(id)
    return next
  }
  return new Set([...selection, ...ids])
}
