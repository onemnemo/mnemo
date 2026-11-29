import { describe, expect, it } from "vitest"

import { anchorsFor, edgeShape } from "../canvas/edge-paths"
import { dockClearance } from "./toolbar/placement"
import {
  BAR_GAP,
  BAR_LIFT,
  BAR_SCALE_FLOOR,
  FLYOUT_EDGE,
  FLYOUT_GAP,
  barScale,
  boxesAnchor,
  clampBar,
  edgeAnchor,
  flyoutSide,
  nextPlacement,
} from "./anchor"

const BAR = { width: 300, height: 40 }
const PANE = { width: 1000, height: 700 }

function box(x: number, y: number, width = 100, height = 40) {
  return { x, y, width, height }
}

describe("clampBar", () => {
  it("sits the bar's bottom edge above the point, by the lift", () => {
    expect(clampBar({ x: 500, y: 400 }, BAR, PANE)).toEqual({ x: 500, y: 400 - BAR_LIFT })
  })

  it("keeps a bar over something near the left edge fully on the pane", () => {
    const placed = clampBar({ x: 10, y: 400 }, BAR, PANE)

    expect(placed.x - BAR.width / 2).toBeGreaterThanOrEqual(0)
  })

  it("keeps a bar over something near the right edge fully on the pane", () => {
    const placed = clampBar({ x: 990, y: 400 }, BAR, PANE)

    expect(placed.x + BAR.width / 2).toBeLessThanOrEqual(PANE.width)
  })

  it("drops a bar over something at the top down far enough to be seen", () => {
    const placed = clampBar({ x: 500, y: 4 }, BAR, PANE)

    expect(placed.y).toBe(BAR.height + BAR_GAP)
  })

  it("keeps a bar over something at the bottom clear of the toolbar docked there", () => {
    const placed = clampBar({ x: 500, y: 699 }, BAR, PANE)

    expect(placed.y).toBe(PANE.height - dockClearance("bottom").bottom)
  })

  it("keeps clear of whichever edge the toolbar is docked to instead", () => {
    const left = dockClearance("left")
    expect(clampBar({ x: 10, y: 400 }, BAR, PANE, left).x - BAR.width / 2).toBeGreaterThanOrEqual(left.left)
    expect(clampBar({ x: 500, y: 699 }, BAR, PANE, left).y).toBe(699 - BAR_LIFT)

    const top = dockClearance("top")
    expect(clampBar({ x: 500, y: 4 }, BAR, PANE, top).y).toBe(top.top + BAR.height + BAR_GAP)
  })

  it("puts the bar on the pane when the pane is smaller than the bar", () => {
    const placed = clampBar({ x: 40, y: 30 }, BAR, { width: 120, height: 80 })

    expect(placed).toEqual({ x: BAR.width / 2 + BAR_GAP, y: BAR.height + BAR_GAP })
  })
})

describe("nextPlacement", () => {
  const sizes = { bar: BAR, pane: PANE }
  const toPane = (point: { x: number; y: number }) => ({ x: point.x * 2, y: point.y * 2 })

  it("places on the first frame, with nothing to compare against", () => {
    const next = nextPlacement({ world: { x: 100, y: 100 }, toPane, measure: () => sizes, last: null })

    expect(next).toEqual({ anchor: { x: 200, y: 200 }, at: { x: 200, y: 200 - BAR_LIFT } })
  })

  it("writes nothing when there is nothing to sit over", () => {
    expect(nextPlacement({ world: null, toPane, measure: () => sizes, last: null })).toBeNull()
  })

  it("writes nothing on a frame where the anchor has not moved", () => {
    const next = nextPlacement({
      world: { x: 100, y: 100 },
      toPane,
      measure: () => sizes,
      last: { x: 200, y: 200 },
    })

    expect(next).toBeNull()
  })

  it("does not measure on a frame it is not going to write", () => {
    let measured = 0
    const measure = () => {
      measured += 1
      return sizes
    }

    nextPlacement({ world: { x: 100, y: 100 }, toPane, measure, last: { x: 200, y: 200 } })
    expect(measured).toBe(0)

    nextPlacement({ world: { x: 101, y: 100 }, toPane, measure, last: { x: 200, y: 200 } })
    expect(measured).toBe(1)
  })

  it("compares the unclamped anchor", () => {
    const first = nextPlacement({ world: { x: 100, y: 1 }, toPane, measure: () => sizes, last: null })
    const second = nextPlacement({ world: { x: 100, y: 4 }, toPane, measure: () => sizes, last: first!.anchor })

    expect(first!.at).toEqual(second!.at)
    expect(second!.anchor).not.toEqual(first!.anchor)
  })
})

describe("flyoutSide", () => {
  const PANE_SPAN = { top: 120, bottom: 820 }

  it("opens above a control with room over it", () => {
    expect(flyoutSide({ top: 500, bottom: 540 }, PANE_SPAN, 200)).toBe("above")
  })

  it("keeps a panel that fits above exactly, above", () => {
    const control = { top: PANE_SPAN.top + 200 + FLYOUT_GAP + FLYOUT_EDGE, bottom: 900 }

    expect(flyoutSide(control, PANE_SPAN, 200)).toBe("above")
  })

  it("flips below a bar clamped against the top of the pane", () => {
    const control = { top: PANE_SPAN.top + BAR_GAP, bottom: PANE_SPAN.top + BAR_GAP + 40 }

    expect(flyoutSide(control, PANE_SPAN, 200)).toBe("below")
  })

  it("takes the roomier side when the pane is too short for either", () => {
    const short = { top: 0, bottom: 300 }

    expect(flyoutSide({ top: 80, bottom: 120 }, short, 400)).toBe("below")
    expect(flyoutSide({ top: 200, bottom: 240 }, short, 400)).toBe("above")
  })

  it("measures against the pane's bounds", () => {
    const control = { top: 300, bottom: 340 }

    expect(flyoutSide(control, { top: 0, bottom: 900 }, 220)).toBe("above")
    expect(flyoutSide(control, { top: 240, bottom: 900 }, 220)).toBe("below")
  })
})

describe("boxesAnchor", () => {
  it("has nothing to say about an empty selection", () => {
    expect(boxesAnchor([])).toBeNull()
  })

  it("hangs over the top centre of one box", () => {
    expect(boxesAnchor([box(100, 200)])).toEqual({ x: 150, y: 200 })
  })

  it("spans every box, including one that sits above the rest", () => {
    const anchor = boxesAnchor([box(100, 300), box(500, 180), box(300, 400)])

    expect(anchor).toEqual({ x: (100 + 600) / 2, y: 180 })
  })
})

describe("edgeAnchor", () => {
  const from = box(0, 0)
  const to = box(400, 300)

  it("hangs a straight run's bar over the middle of the run", () => {
    expect(edgeAnchor("straight", from, to)).toEqual({ x: 250, y: 170 })
  })

  it("puts every routing where that routing's own label goes", () => {
    for (const routing of ["curve", "straight", "orthogonal"] as const) {
      const anchor = edgeAnchor(routing, from, to)
      expect(anchor).toEqual(edgeShape(routing, anchorsFor(from, to)).label)
    }
  })
})

describe("barScale", () => {
  it("follows the map down as it zooms out, to a floor", () => {
    expect(barScale(0.85)).toBe(0.85)
    expect(barScale(0.3)).toBe(BAR_SCALE_FLOOR)
  })

  it("never grows past full size when zoomed in", () => {
    expect(barScale(2.5)).toBe(1)
  })

  it("clamps a shrunk bar by the size it is drawn at", () => {
    const toPane = (point: { x: number; y: number }) => point
    const measure = () => ({ bar: BAR, pane: PANE })
    const full = nextPlacement({ world: { x: 990, y: 400 }, toPane, measure, last: null })!
    const shrunk = nextPlacement({ world: { x: 990, y: 400 }, toPane, measure, last: null, scale: 0.7 })!
    expect(shrunk.at.x).toBeGreaterThan(full.at.x)
    expect(shrunk.at.x).toBe(clampBar({ x: 990, y: 400 }, { width: 210, height: 28 }, PANE).x)
  })
})
