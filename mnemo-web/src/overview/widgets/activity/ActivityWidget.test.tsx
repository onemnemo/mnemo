// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import type { ActivityDay } from "../../data/useDailyActivity"
import { mountWidget, type Mounted } from "../test-mount"
import { LEVELS } from "./levels"

const state = vi.hoisted(() => ({ data: null as unknown }))

vi.mock("../../data/useDailyActivity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../data/useDailyActivity")>()),
  useDailyActivity: () => state.data,
}))

const days: ActivityDay[] = Array.from({ length: 28 }, (_, index) => ({
  day: new Date(Date.UTC(2026, 9, 22 + index)).toISOString().slice(0, 10),
  reviews: index % 3 === 0 ? 0 : index,
  minutes: 0,
  sessions: 0,
}))

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, rows: number, data: unknown = { state: "ready", days, retry: () => {} }) {
  state.data = data
  mounted = mountWidget("mnemo.activity", { columns, rows })
  return mounted.container
}

describe("ActivityWidget", () => {
  it.each([
    [2, 1],
    [4, 1],
  ])("draws the squares with no legend at %ix%i", (columns, rows) => {
    const view = show(columns, rows)
    expect(view.querySelectorAll("span[title]").length).toBeGreaterThan(0)
    expect(view.textContent).toContain("ReviewsTotalMany")
    expect(view.textContent).not.toContain("Less")
  })

  it("adds the legend with every rung of the ramp at 2x2", () => {
    const view = show(2, 2)
    expect(view.textContent).toContain("Less")
    expect(view.textContent).toContain("More")
    expect(view.querySelectorAll("span.size-\\[10px\\]").length).toBe(LEVELS.length)
  })

  it("draws a quiet year as empty squares with a zero count", () => {
    const quiet = days.map((day) => ({ ...day, reviews: 0 }))
    const view = show(2, 1, { state: "ready", days: quiet, retry: () => {} })
    expect(view.textContent).toContain("ReviewsTotalMany")
    expect(view.querySelectorAll("span[title].bg-frame-active").length).toBeGreaterThan(0)
  })

  it("keeps the count and the empty squares and adds no sentence for a year with no review", () => {
    const quiet = days.map((day) => ({ ...day, reviews: 0 }))
    const view = show(2, 1, { state: "ready", days: quiet, retry: () => {} })
    expect(view.textContent).toBe("TitleReviewsTotalMany")
    const squares = [...view.querySelectorAll("span[title]")]
    expect(squares.length).toBeGreaterThan(0)
    expect(squares.every((square) => square.className.includes("bg-frame-active"))).toBe(true)
  })

  it("paints a loading state and an error with a retry", () => {
    expect(show(2, 1, { state: "loading", days: [], retry: () => {} }).querySelector("[data-slot=skeleton]")).not.toBeNull()
    mounted?.unmount()
    expect(show(2, 1, { state: "error", days: [], retry: () => {} }).textContent).toContain("Retry")
  })
})
