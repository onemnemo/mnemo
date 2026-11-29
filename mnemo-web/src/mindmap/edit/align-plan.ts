import { computeAlign, DISTRIBUTE_MIN, type AlignBox, type AlignMove, type AlignOp } from "./align"
import type { Point } from "../model/scene"

export interface AlignCandidate extends AlignBox {
  readonly members?: readonly string[]
}

export function alignTargets(selected: readonly AlignCandidate[]): AlignCandidate[] {
  const carried = new Set<string>()
  for (const candidate of selected) {
    for (const id of candidate.members ?? []) {
      carried.add(id)
    }
  }
  return carried.size === 0 ? [...selected] : selected.filter((candidate) => !carried.has(candidate.id))
}

export function canDistribute(selected: readonly AlignCandidate[]): boolean {
  return alignTargets(selected).length >= DISTRIBUTE_MIN
}

export function planAlign(
  op: AlignOp,
  selected: readonly AlignCandidate[],
  originOf: (id: string) => Point | undefined,
): AlignMove[] {
  const targets = alignTargets(selected)
  const moves = computeAlign(op, targets)
  if (moves.length === 0) {
    return []
  }

  const byId = new Map(targets.map((target) => [target.id, target] as const))
  const planned: AlignMove[] = [...moves]
  // The first frame to claim a member moves it. Tools never name one member in two frames.
  const claimed = new Set<string>()

  for (const move of moves) {
    const frame = byId.get(move.id)
    if (!frame?.members?.length) {
      continue
    }
    const dx = move.x - frame.x
    const dy = move.y - frame.y
    for (const id of frame.members) {
      if (claimed.has(id)) {
        continue
      }
      claimed.add(id)
      const origin = originOf(id)
      if (origin) {
        planned.push({ id, x: origin.x + dx, y: origin.y + dy })
      }
    }
  }

  return planned
}
