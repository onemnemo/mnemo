import { describe, expect, it } from "vitest"

import {
  CHIP_RADIUS,
  clampRing,
  HANDOVER_DWELL,
  HUB_RADIUS,
  LATCH_DWELL,
  RING_EDGE,
  RING_OUTER,
  PETAL_HEIGHT,
  PETAL_ROUND,
  PETAL_RADIUS,
  PETAL_WIDTH,
  RING_START,
  sectorAngle,
  stepRing,
  subAngle,
  subStep,
  SUB_INNER,
  SUB_RADIUS,
  type RingSlot,
  type RingState,
} from "./radial"

/** A pointer `degrees` clockwise from straight up, `radius` out. */
function offset(degrees: number, radius: number): [number, number] {
  const angle = (degrees * Math.PI) / 180
  return [Math.sin(angle) * radius, -Math.cos(angle) * radius]
}

const plain = (count: number): RingSlot[] => Array.from({ length: count }, () => ({ subs: 0 }))

function mainAt(degrees: number, count: number) {
  return stepRing(RING_START, ...offset(degrees, 90), 0, plain(count)).hit.hot
}

/**
 * Moves the pointer along a straight line from where it is to a polar point at a constant speed,
 * one event every 8 ms, the rate a real pointer reports at.
 */
function travel(state: RingState, to: [number, number], speed: number, slots: readonly RingSlot[]): RingState {
  const from = state.last ?? { x: 0, y: 0, t: 0 }
  const [x, y] = offset(...to)
  const length = Math.hypot(x - from.x, y - from.y)
  const steps = Math.max(1, Math.ceil(length / (speed * 8)))
  let next = state
  for (let i = 1; i <= steps; i++) {
    next = stepRing(next, from.x + ((x - from.x) * i) / steps, from.y + ((y - from.y) * i) / steps, from.t + i * 8, slots)
  }
  return next
}

/** Holds the pointer still for `ms`, which reports as tiny moves on the same spot. */
function rest(state: RingState, ms: number, slots: readonly RingSlot[]): RingState {
  let next = state
  const at = state.last ?? { x: 0, y: 0, t: 0 }
  for (let t = 8; t <= ms; t += 8) {
    next = stepRing(next, at.x + (t % 16 === 0 ? 0.1 : 0), at.y, at.t + t, slots)
  }
  return next
}

// The element ring: Colour (8 swatches), Node shape (4), Connect, Link (2), Collapse, Frame, Align (8), Pin.
const ELEMENT: RingSlot[] = [{ subs: 8 }, { subs: 4 }, { subs: 0 }, { subs: 2 }, { subs: 0 }, { subs: 0 }, { subs: 8 }, { subs: 0 }]

describe("stepRing on the main ring", () => {
  it("picks nothing over the hub", () => {
    expect(stepRing(RING_START, 0, 0, 0, plain(8)).hit).toEqual({ hot: null, sub: null })
    expect(stepRing(RING_START, ...offset(30, HUB_RADIUS - 1), 0, plain(8)).hit.hot).toBeNull()
    expect(stepRing(RING_START, ...offset(30, HUB_RADIUS), 0, plain(8)).hit.hot).not.toBeNull()
  })

  it("splits sectors half a step either side of their centre at every count", () => {
    for (let count = 2; count <= 9; count++) {
      const step = 360 / count
      expect(mainAt(0, count)).toBe(0)
      for (let i = 0; i < count; i++) {
        const boundary = i * step + step / 2
        expect(mainAt(boundary - 0.25, count)).toBe(i)
        expect(mainAt(boundary + 0.25, count)).toBe((i + 1) % count)
      }
    }
  })

  it("lights a dimmed sector so the hub can name it, but never opens its sub-ring", () => {
    const slots: RingSlot[] = [{ subs: 8, inert: true }, ...plain(7)]
    const out = travel(stepRing(RING_START, ...offset(0, 60), 0, slots), [0, 170], 0.5, slots)
    expect(out.hit).toEqual({ hot: 0, sub: null })
    expect(out.latched).toBeNull()
  })

  it("follows the pointer sliding slowly around the ring, through sectors with sub-rings", () => {
    let state = stepRing(RING_START, ...offset(0, 92), 0, ELEMENT)
    state = rest(state, LATCH_DWELL + 40, ELEMENT)
    expect(state.latched).toBe(0)
    for (const degrees of [30, 60, 90, 120, 135]) {
      state = travel(state, [degrees, 92], 0.2, ELEMENT)
    }
    expect(state.hit.hot).toBe(3)
  })

  it("hands over to the neighbour after a short dwell at ordinary speed", () => {
    let state = rest(stepRing(RING_START, ...offset(0, 92), 0, ELEMENT), 200, ELEMENT)
    state = travel(state, [45, 92], 0.5, ELEMENT)
    state = rest(state, HANDOVER_DWELL + 16, ELEMENT)
    expect(state.hit.hot).toBe(1)
  })

  it("hands over to a neighbour the pointer stopped dead in once the dwell is stepped", () => {
    let state = rest(stepRing(RING_START, ...offset(0, 92), 0, ELEMENT), 200, ELEMENT)
    state = travel(state, [45, 92], 1.5, ELEMENT)
    expect(state.hit.hot).toBe(0)
    const at = state.last!
    state = stepRing(state, at.x, at.y, at.t + HANDOVER_DWELL, ELEMENT)
    expect(state.hit.hot).toBe(1)
  })

  it("lets go when the pointer comes back toward the hub", () => {
    let state = rest(stepRing(RING_START, ...offset(0, 92), 0, ELEMENT), 200, ELEMENT)
    state = travel(state, [45, 56], 1.5, ELEMENT)
    state = travel(state, [45, 92], 1.5, ELEMENT)
    expect(state.hit.hot).toBe(1)
  })
})

describe("stepRing past the rim", () => {
  const far = subAngle(0, 8, 7, 8)

  it("keeps a latched parent through a fast diagonal throw to its farthest item", () => {
    let state = rest(stepRing(RING_START, ...offset(0, 88), 0, ELEMENT), 150, ELEMENT)
    state = travel(state, [far, 164], 1.2, ELEMENT)
    expect(state.hit).toEqual({ hot: 0, sub: 7 })
  })

  it("keeps a parent the pointer only brushed on a throw through its neighbour to a far item", () => {
    let state = travel(stepRing(RING_START, ...offset(0, 60), 0, ELEMENT), [0, 80], 1.5, ELEMENT)
    expect(state.latched).toBeNull()
    state = travel(state, [far, 164], 1.5, ELEMENT)
    expect(state.hit).toEqual({ hot: 0, sub: 7 })
  })

  it("gives the neighbour a throw that settled in it before the rim", () => {
    let state = travel(stepRing(RING_START, ...offset(0, 60), 0, ELEMENT), [0, 80], 1.5, ELEMENT)
    state = travel(state, [45, 100], 1.5, ELEMENT)
    state = rest(state, HANDOVER_DWELL + 16, ELEMENT)
    state = travel(state, [45, 164], 1.5, ELEMENT)
    expect(state.hit.hot).toBe(1)
  })

  it("latches a parent the pointer crosses the rim on, without a dwell", () => {
    const state = travel(stepRing(RING_START, ...offset(0, 60), 0, ELEMENT), [0, 164], 1.5, ELEMENT)
    expect(state.hit.hot).toBe(0)
    expect(state.hit.sub).not.toBeNull()
  })

  it("keeps the parent while sliding along its band, and clamps to its ends", () => {
    let state = travel(stepRing(RING_START, ...offset(0, 60), 0, ELEMENT), [0, 164], 1.5, ELEMENT)
    state = travel(state, [(far + 6) / 2, 164], 0.3, ELEMENT)
    state = travel(state, [far + 6, 164], 0.3, ELEMENT)
    expect(state.hit).toEqual({ hot: 0, sub: 7 })
  })

  it("keeps a two item sub-ring latched well off its axis", () => {
    // Link sits at 135 degrees. The chips only span about 8 degrees either side, but a pointer
    // overshooting to 160 degrees has not left the sector's reach.
    let state = travel(stepRing(RING_START, ...offset(135, 60), 0, ELEMENT), [135, 170], 1.5, ELEMENT)
    state = travel(state, [160, 170], 0.3, ELEMENT)
    expect(state.hit.hot).toBe(3)
    expect(state.hit.sub).toBe(1)
  })

  it("moves to the sector at the pointer's angle once it leaves the band", () => {
    let state = travel(stepRing(RING_START, ...offset(0, 60), 0, ELEMENT), [0, 164], 1.5, ELEMENT)
    state = travel(state, [sectorAngle(3, 8), 164], 0.4, ELEMENT)
    expect(state.hit.hot).toBe(3)
  })

  it("picks no sub item past a sector with no sub-ring", () => {
    const state = travel(stepRing(RING_START, ...offset(90, 60), 0, ELEMENT), [90, 170], 1.5, ELEMENT)
    expect(state.hit).toEqual({ hot: 2, sub: null })
  })

  it("has no outer limit", () => {
    const state = travel(stepRing(RING_START, ...offset(0, 60), 0, ELEMENT), [0, 3000], 3, ELEMENT)
    expect(state.hit.hot).toBe(0)
    expect(state.hit.sub).not.toBeNull()
  })

  it("stays past the main edge only beyond it", () => {
    const at = stepRing(RING_START, ...offset(0, RING_EDGE), 0, ELEMENT)
    expect(at.hit).toEqual({ hot: 0, sub: null })
  })
})

describe("clampRing", () => {
  const pane = { width: 1000, height: 700 }
  const reach = RING_OUTER + 8

  it("leaves a ring that fits where it opened", () => {
    expect(clampRing({ x: 500, y: 350 }, pane)).toEqual({ x: 500, y: 350 })
  })

  it("pulls a ring in from every edge", () => {
    expect(clampRing({ x: 10, y: 10 }, pane)).toEqual({ x: reach, y: reach })
    expect(clampRing({ x: 995, y: 695 }, pane)).toEqual({ x: 1000 - reach, y: 700 - reach })
  })

  it("keeps the bottom band clear for the hint", () => {
    expect(clampRing({ x: 500, y: 695 }, pane, RING_OUTER, 100).y).toBe(700 - reach - 100)
  })

  it("centres a ring on a pane too small to hold it", () => {
    expect(clampRing({ x: 10, y: 10 }, { width: 200, height: 150 })).toEqual({ x: 100, y: 75 })
  })
})

/** The points of a petal's outline that stray farthest from its axis: the edge middles and each rounded corner's far point. */
function petalExtremes(centre: { x: number; y: number }) {
  const hw = PETAL_WIDTH / 2
  const hh = PETAL_HEIGHT / 2
  const c = PETAL_ROUND * Math.SQRT1_2
  const points: [number, number][] = [[hw, 0], [-hw, 0], [0, hh], [0, -hh]]
  for (const sx of [1, -1]) {
    for (const sy of [1, -1]) {
      points.push([sx * (hw - PETAL_ROUND + c), sy * (hh - PETAL_ROUND + c)])
    }
  }
  return points.map(([x, y]) => ({ x: centre.x + x, y: centre.y + y }))
}

describe("the petals' hit areas", () => {
  const centres = Array.from({ length: 8 }, (_, i) => {
    const angle = (sectorAngle(i, 8) * Math.PI) / 180
    return { x: Math.sin(angle) * PETAL_RADIUS, y: -Math.cos(angle) * PETAL_RADIUS }
  })

  it("give every point of a petal to its own sector", () => {
    centres.forEach((centre, i) => {
      for (const point of petalExtremes(centre)) {
        expect(stepRing(RING_START, point.x, point.y, 0, plain(8)).hit.hot).toBe(i)
      }
    })
  })

  it("give a point in the gap between two petals to the nearer sector", () => {
    for (let i = 0; i < 8; i++) {
      const between = sectorAngle(i, 8) + 22.5
      for (const side of [-1, 1]) {
        const [x, y] = offset(between + side * 0.5, PETAL_RADIUS)
        expect(stepRing(RING_START, x, y, 0, plain(8)).hit.hot).toBe((i + (side > 0 ? 1 : 0)) % 8)
      }
    }
  })

  it("never overlap one another", () => {
    for (let a = 0; a < 8; a++) {
      for (let b = a + 1; b < 8; b++) {
        const apart = Math.abs(centres[a].x - centres[b].x) >= PETAL_WIDTH || Math.abs(centres[a].y - centres[b].y) >= PETAL_HEIGHT
        expect(apart).toBe(true)
      }
    }
  })

  it("keep the petals clear of the hub and inside the main edge, and the chips beyond it", () => {
    expect(PETAL_RADIUS - PETAL_HEIGHT / 2).toBeGreaterThan(HUB_RADIUS)
    expect(PETAL_RADIUS + Math.hypot(PETAL_WIDTH, PETAL_HEIGHT) / 2).toBeLessThanOrEqual(RING_OUTER + 1)
    expect(RING_OUTER).toBeLessThan(RING_EDGE)
    expect(RING_EDGE).toBeLessThan(SUB_INNER)
  })

  it("fit a long sub list on a 135 degree arc, and keep a short one's chips apart", () => {
    expect(subStep(8) * 8).toBeLessThanOrEqual(135)
    expect(subStep(12) * 12).toBeLessThanOrEqual(135)
    expect(2 * SUB_RADIUS * Math.sin((subStep(8) * Math.PI) / 360)).toBeGreaterThan(CHIP_RADIUS * 2)
  })
})
