// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"

const state = vi.hoisted(() => ({ result: null as unknown, days: 0 }))

vi.mock("@/flashcards/api", () => ({
  useReviewForecastQuery: (days: number) => {
    state.days = days
    return state.result
  },
}))

const points = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    day: new Date(Date.UTC(2026, 10, 19 + index)).toISOString().slice(0, 10),
    due: index === 0 ? 20 : 5,
    new: 2,
  }))

const ok = (count: number) => ({ isPending: false, isError: false, isSuccess: true, data: points(count), refetch: () => {} })

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, rows: number, result: unknown, settings?: Record<string, string>) {
  state.result = result
  mounted = mountWidget("mnemo.forecast", { columns, rows }, { settings })
  return mounted.container
}

describe("ForecastWidget", () => {
  it("draws a week of bars at 2x1 with the total in the head", () => {
    const view = show(2, 1, ok(7))
    expect(view.querySelectorAll("div[title]").length).toBe(7)
    expect(view.textContent).toContain("TotalInWindow")
    expect(view.textContent).not.toContain("SummaryToday")
    expect(view.querySelectorAll(".bg-ink").length).toBe(1)
  })

  it("asks for the configured window at 4x1", () => {
    const view = show(4, 1, ok(30), { days: "30" })
    expect(state.days).toBe(30)
    expect(view.querySelectorAll("div[title]").length).toBe(30)
  })

  it("adds today, tomorrow and the week above the chart at 2x2", () => {
    const view = show(2, 2, ok(7))
    expect(view.textContent).toContain("SummaryToday")
    expect(view.textContent).toContain("SummaryTomorrow")
    expect(view.textContent).toContain("SummaryWeek")
    expect(view.textContent).toContain("22")
    expect(view.textContent).toContain("64")
  })

  it("draws no bar heights when nothing is due", () => {
    const empty = { ...ok(7), data: points(7).map((point) => ({ ...point, due: 0, new: 0 })) }
    const view = show(2, 1, empty)
    expect([...view.querySelectorAll<HTMLElement>("div[title]")].every((bar) => bar.style.minHeight === "0px")).toBe(true)
  })

  it("paints a loading state and an error with a retry", () => {
    expect(show(2, 1, { isPending: true, isError: false, isSuccess: false }).querySelector("[data-slot=skeleton]")).not.toBeNull()
    mounted?.unmount()
    expect(show(2, 1, { isPending: false, isError: true, isSuccess: false, refetch: () => {} }).textContent).toContain("Retry")
  })
})
