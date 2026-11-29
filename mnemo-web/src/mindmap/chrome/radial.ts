export const HUB_RADIUS = 44

export const PETAL_RADIUS = 104
export const PETAL_WIDTH = 64
export const PETAL_HEIGHT = 54
export const PETAL_ROUND = 14

export const RING_OUTER = 146

export const RING_EDGE = 150

export const SUB_RADIUS = 178
export const CHIP_RADIUS = 20
export const SUB_INNER = SUB_RADIUS - CHIP_RADIUS
export const SUB_OUTER = SUB_RADIUS + CHIP_RADIUS

// Sub-rings may run past this edge. The hub still names their picks.
const PANE_MARGIN = 8

export const MOST_CUTOUTS = 20

export interface RingSlot {
  readonly subs: number
  readonly inert?: boolean
}

export interface RingHit {
  readonly hot: number | null
  readonly sub: number | null
}

export const NO_HIT: RingHit = { hot: null, sub: null }

function angleOf(dx: number, dy: number): number {
  return ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360
}

// Degrees within [-180, 180).
function turn(a: number, b: number): number {
  return ((((a - b + 180) % 360) + 360) % 360) - 180
}

export function subStep(items: number): number {
  return Math.min(16, 135 / items)
}

export function sectorAngle(index: number, count: number): number {
  return (index * 360) / count
}

export function subAngle(index: number, count: number, item: number, items: number): number {
  return sectorAngle(index, count) + (item - (items - 1) / 2) * subStep(items)
}

export function sectorAt(angle: number, count: number): number {
  const step = 360 / count
  const normal = ((angle % 360) + 360) % 360
  return Math.floor((normal + step / 2) / step) % count
}

function reach(items: number): number {
  const step = Math.min(30, 135 / items)
  return (items * step) / 2 + step / 2
}

function subAt(angle: number, index: number, slots: readonly RingSlot[]): number {
  const items = slots[index].subs
  const step = subStep(items)
  const offset = turn(angle, sectorAngle(index, slots.length))
  return Math.max(0, Math.min(items - 1, Math.round(offset / step + (items - 1) / 2)))
}

export const LATCH_DWELL = 120
const LATCH_DROP_RADIUS = 60
const SLOW = 0.35
const FAST = 0.6
export const HANDOVER_DWELL = 60

export interface RingState {
  readonly hit: RingHit
  readonly latched: number | null
  readonly hotSince: number
  readonly before: number | null
  readonly candidate: number | null
  readonly candidateSince: number
  // Pointer speed in px/ms and smoothed.
  readonly speed: number
  readonly last: { readonly x: number; readonly y: number; readonly t: number } | null
}

export const RING_START: RingState = {
  hit: NO_HIT,
  latched: null,
  hotSince: 0,
  before: null,
  candidate: null,
  candidateSince: 0,
  speed: 0,
  last: null,
}

export function stepRing(state: RingState, dx: number, dy: number, t: number, slots: readonly RingSlot[]): RingState {
  const last = { x: dx, y: dy, t }
  const dt = state.last ? t - state.last.t : 0
  const speed =
    state.last && dt > 0 ? 0.6 * (Math.hypot(dx - state.last.x, dy - state.last.y) / dt) + 0.4 * state.speed : state.speed

  const radius = Math.hypot(dx, dy)
  if (slots.length === 0 || radius < HUB_RADIUS) {
    return { ...RING_START, speed, last }
  }

  const latchable = (index: number | null): index is number =>
    index !== null && index < slots.length && slots[index].subs > 0 && !slots[index].inert
  const angle = angleOf(dx, dy)
  const main = sectorAt(angle, slots.length)
  const previous = state.hit.hot

  let latched = state.latched
  if (latched === null && latchable(previous) && t - state.hotSince >= LATCH_DWELL) {
    latched = previous
  }
  if (
    latched !== null &&
    (radius < LATCH_DROP_RADIUS ||
      Math.abs(turn(angle, sectorAngle(latched, slots.length))) > reach(slots[latched].subs))
  ) {
    latched = null
  }

  let hot = main
  let candidate: number | null = null
  let candidateSince = state.candidateSince
  if (latched !== null && main !== latched && radius <= RING_EDGE) {
    candidate = main
    if (state.candidate !== main) {
      candidateSince = t
    }
    const handover = speed < SLOW || (speed <= FAST && t - candidateSince >= HANDOVER_DWELL)
    if (handover) {
      latched = null
      candidate = null
    } else {
      hot = latched
    }
  } else if (latched !== null) {
    hot = latched
  }

  if (latched === null && radius > RING_EDGE) {
    // A fast pointer crossing the rim into a sub-ring arc picks a far item.
    const hotFor = hot === previous ? t - state.hotSince : 0
    const before = state.before
    if (
      before !== null &&
      hot !== before &&
      hotFor < HANDOVER_DWELL &&
      speed >= SLOW &&
      latchable(before) &&
      Math.abs(turn(angle, sectorAngle(before, slots.length))) <= reach(slots[before].subs)
    ) {
      hot = before
    }
    if (latchable(hot)) {
      latched = hot
    }
  }
  const sub = radius > RING_EDGE && latchable(hot) && latched === hot ? subAt(angle, hot, slots) : null

  return {
    hit: { hot, sub },
    latched,
    hotSince: hot === previous ? state.hotSince : t,
    before: hot === previous ? state.before : previous,
    candidate,
    candidateSince,
    speed,
    last,
  }
}

export function clampRing(
  at: { x: number; y: number },
  pane: { width: number; height: number },
  outer = RING_OUTER,
  bottom = 0,
) {
  const reach = outer + PANE_MARGIN
  const clamp = (value: number, size: number, low: number, high: number) =>
    size < low + high ? size / 2 : Math.min(Math.max(value, low), size - high)
  return {
    x: clamp(at.x, pane.width, reach, reach),
    y: clamp(at.y, pane.height, reach, reach + bottom),
  }
}

export function polar(degrees: number, radius: number): { x: number; y: number } {
  const angle = (degrees * Math.PI) / 180
  return { x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius }
}
