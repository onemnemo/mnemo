/**
 * Where a roving radio group's selection moves for a key, or null for a key that does not move it.
 *
 * The arrows step and wrap, Home and End jump to the ends, and `skip` names indexes that cannot be
 * chosen. Each group keeps its own focus call.
 */
export function rovingIndex(key: string, index: number, count: number, skip?: (at: number) => boolean): number | null {
  let start: number
  let direction: 1 | -1
  if (key === "ArrowRight" || key === "ArrowDown") [start, direction] = [index + 1, 1]
  else if (key === "ArrowLeft" || key === "ArrowUp") [start, direction] = [index - 1, -1]
  else if (key === "Home") [start, direction] = [0, 1]
  else if (key === "End") [start, direction] = [count - 1, -1]
  else return null

  for (let hop = 0; hop < count; hop++) {
    const at = (((start + direction * hop) % count) + count) % count
    if (!skip?.(at)) return at
  }
  return null
}
