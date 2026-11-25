// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import type { ActivityDay } from "../../data/useDailyActivity"
import { mountWidget, type Mounted } from "../test-mount"

const state = vi.hoisted(() => ({ data: null as unknown }))

vi.mock("../../data/useDailyActivity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../data/useDailyActivity")>()),
  useDailyActivity: () => state.data,
}))

/** Thirty days ending 2026-11-18, the last twelve studied. */
const days: ActivityDay[] = Array.from({ length: 30 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 10, 18 - (29 - index)))
  return { day: date.toISOString().slice(0, 10), reviews: index >= 18 ? 10 : 0, minutes: 0, sessions: 0 }
})

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, data: unknown = { state: "ready", days, retry: () => {} }) {
  state.data = data
  mounted = mountWidget("mnemo.streak", { columns, rows: 1 })
  return mounted.container
}

describe("StreakWidget", () => {
  it("shows the run and the week as dots at one column", () => {
    const view = show(1)
    expect(view.textContent).toContain("12")
    expect(view.querySelectorAll("span.rounded-full").length).toBe(7)
    expect(view.querySelectorAll("span.bg-tone-amber").length).toBe(7)
  })

  it("adds weekday initials at two columns", () => {
    const view = show(2)
    expect(view.querySelectorAll("span.rounded-full").length).toBe(7)
    expect(view.querySelectorAll("span.text-\\[11px\\]").length).toBe(7)
  })

  it("shows a fortnight at four columns", () => {
    expect(show(4).querySelectorAll("span.rounded-full").length).toBe(14)
  })

  it("names the best run only when it beats the current one", () => {
    expect(show(2).textContent).not.toContain("BestFormat")
    mounted?.unmount()
    const longer = days.map((day, index) => (index < 17 ? { ...day, reviews: 3 } : day))
    expect(show(2, { state: "ready", days: longer, retry: () => {} }).textContent).toContain("BestFormat")
  })

  it("draws grey dots and a zero for a quiet week after earlier study", () => {
    const quiet = days.map((day, index) => ({ ...day, reviews: index === 0 ? 4 : 0 }))
    const view = show(1, { state: "ready", days: quiet, retry: () => {} })
    expect(view.textContent).toContain("0")
    expect(view.querySelectorAll("span.bg-tone-amber").length).toBe(0)
  })

  it.each([1, 2, 4])("shows only a faint zero before any review at %i columns", (columns) => {
    const none = days.map((day) => ({ ...day, reviews: 0 }))
    const view = show(columns, { state: "ready", days: none, retry: () => {} })
    expect(view.textContent).toBe("Title0")
    expect(view.querySelector(".text-ink-4")?.textContent).toBe("0")
    expect(view.querySelectorAll("span.rounded-full").length).toBe(0)
  })

  it("paints a loading state", () => {
    expect(show(1, { state: "loading", days: [], retry: () => {} }).querySelector("[data-slot=skeleton]")).not.toBeNull()
  })
})
