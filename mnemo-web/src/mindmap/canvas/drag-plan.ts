import type { Point } from '../model/scene'

export interface DragPlan {
  readonly ids: readonly string[]
  readonly origins: ReadonlyMap<string, Point>
}

export interface DragPlanInput {
  readonly pressedId: string
  readonly selection: ReadonlySet<string>
  readonly membersOf: (id: string) => readonly string[] | undefined
  readonly positionOf: (id: string) => Point | undefined
}

// Frames cannot nest. One level of expansion needs no cycle guard.
export function planDrag(input: DragPlanInput): DragPlan {
  const { pressedId, selection, membersOf, positionOf } = input

  const roots = selection.has(pressedId) ? [pressedId, ...selection] : [pressedId]

  const ids: string[] = []
  const seen = new Set<string>()
  const origins = new Map<string, Point>()

  const add = (id: string): void => {
    if (seen.has(id)) return
    seen.add(id)
    const origin = positionOf(id)
    if (!origin) return
    ids.push(id)
    origins.set(id, origin)
  }

  for (const id of roots) {
    add(id)
    for (const memberId of membersOf(id) ?? []) add(memberId)
  }

  return { ids, origins }
}

export function positionAt(plan: DragPlan, id: string, dx: number, dy: number): Point | undefined {
  const origin = plan.origins.get(id)
  return origin ? { x: origin.x + dx, y: origin.y + dy } : undefined
}
