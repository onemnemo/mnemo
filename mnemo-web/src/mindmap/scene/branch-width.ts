// The branch edge and the rule under a plain node must match or the join shows as a step.

/** Deeper branches keep the last width so deep maps do not fade to hairlines. */
const WIDTHS = [7, 3.5, 2.4, 2, 2] as const

export function branchWidth(depth: number): number {
  if (depth <= 0) {
    return WIDTHS[0]
  }
  return WIDTHS[Math.min(depth, WIDTHS.length - 1)]
}

export const underlineWidth = branchWidth
