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

  it("keeps flat bars and no sentence when nothing is due", () => {
    const flat = { ...ok(7), data: points(7).map((point) => ({ ...point, due: 0, new: 0 })) }
    const view = show(2, 1, flat)
    const bars = [...view.querySelectorAll<HTMLElement>("div[title]")]
    expect(bars.length).toBe(7)
    expect(bars.every((bar) => bar.style.minHeight === "2px" && bar.className.includes("bg-frame-active"))).toBe(true)
    expect(view.querySelector(".bg-ink")).toBeNull()
    expect(view.textContent).toMatch(/^TitleTotalInWindow\p{L}{0,7}$/u)
  })

  it("draws a day with nothing due as a thin stub and a light day at the minimum bar", () => {
    const mixed = { ...ok(7), data: points(7).map((point, index) => ({ ...point, due: index === 1 ? 0 : 1, new: 0 })) }
    const bars = [...show(2, 1, mixed).querySelectorAll<HTMLElement>("div[title]")]
    expect(bars[1].style.minHeight).toBe("2px")
    expect(bars[1].className).toContain("bg-frame-active")
    expect(bars[2].style.minHeight).toBe("8px")
  })

  it("does not let one huge day flatten the rest, and keeps its true number", () => {
    const spike = { ...ok(7), data: points(7).map((point, index) => ({ ...point, due: index === 0 ? 580 : 20, new: 2 })) }
    const view = show(2, 1, spike)
    const bars = [...view.querySelectorAll<HTMLElement>("div[title]")]
    expect(bars[0].style.height).toBe("100%")
    expect(bars[0].title).toContain("582")
    // 22 against a cap of 44 is half the chart, not a hairline under 582.
    expect(bars[1].style.height).toBe("50%")
    expect(view.textContent).toContain("TotalInWindow")
  })

  it("paints a loading state and an error with a retry", () => {
    expect(show(2, 1, { isPending: true, isError: false, isSuccess: false }).querySelector("[data-slot=skeleton]")).not.toBeNull()
    mounted?.unmount()
    expect(show(2, 1, { isPending: false, isError: true, isSuccess: false, refetch: () => {} }).textContent).toContain("Retry")
  })
})
