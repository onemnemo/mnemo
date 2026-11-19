// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"
import type { StudyGoal } from "./goals"

const state = vi.hoisted(() => ({ data: null as unknown }))

vi.mock("./useStudyGoals", () => ({ useStudyGoals: () => state.data }))

const goals: StudyGoal[] = [
  { titleKey: "CardsReviewed", completed: 32, target: 50, percent: 64 },
  { titleKey: "SessionsCompleted", completed: 3, target: 3, percent: 100 },
  { titleKey: "MinutesStudied", completed: 10, target: 30, percent: 33 },
]

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, rows: number, data: unknown = { state: "ready", goals, retry: () => {} }) {
  state.data = data
  mounted = mountWidget("mnemo.study-goals", { columns, rows })
  return mounted.container
}

describe("StudyGoalsWidget", () => {
  it("shows only the lead goal as a number and a bar at 1x1", () => {
    const view = show(1, 1)
    expect(view.textContent).toContain("32")
    expect(view.textContent).toContain("CardsReviewedShort")
    expect(view.textContent).not.toContain("SessionsCompletedShort")
    expect(view.querySelectorAll("[role=progressbar]").length).toBe(1)
  })

  it.each([
    [2, 1],
    [4, 1],
  ])("sets the three goals side by side at %ix%i", (columns, rows) => {
    const view = show(columns, rows)
    expect(view.querySelectorAll("[role=progressbar]").length).toBe(3)
    expect(view.textContent).toContain("SessionsCompletedShort")
  })

  it.each([
    [1, 2],
    [2, 2],
  ])("stacks the three goals with their full names at %ix%i", (columns, rows) => {
    const view = show(columns, rows)
    expect(view.querySelectorAll("[role=progressbar]").length).toBe(3)
    expect(view.textContent).toContain("MinutesStudied")
    expect(view.textContent).not.toContain("MinutesStudiedShort")
  })

  it("fills a met goal's bar completely and leaves a quiet day empty", () => {
    const view = show(2, 1)
    const fills = [...view.querySelectorAll<HTMLElement>("[role=progressbar] > span")].map((fill) => fill.style.width)
    expect(fills).toEqual(["64%", "100%", "33%"])

    mounted?.unmount()
    const quiet = goals.map((goal) => ({ ...goal, completed: 0, percent: 0 }))
    const empty = show(2, 1, { state: "ready", goals: quiet, retry: () => {} })
    expect([...empty.querySelectorAll<HTMLElement>("[role=progressbar] > span")].every((fill) => fill.style.width === "0%")).toBe(true)
  })

  it("paints a loading state and an error with a retry", () => {
    expect(show(2, 1, { state: "loading", goals: [], retry: () => {} }).querySelector("[data-slot=skeleton]")).not.toBeNull()
    mounted?.unmount()
    expect(show(2, 1, { state: "error", goals: [], retry: () => {} }).textContent).toContain("Retry")
  })
})
