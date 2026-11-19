// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"

const state = vi.hoisted(() => ({ data: null as unknown }))

vi.mock("./useUsageSummary", () => ({ useUsageSummary: () => state.data }))

const ready = {
  state: "ready",
  periodDays: 7,
  reviewMetric: true,
  cardsReviewed: 1234,
  launches: 40,
  notesCreated: 12,
  practiceSeconds: 600,
  notesEditorSeconds: 1200,
  flashcardsSeconds: 0,
  retry: () => {},
}

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, rows: number, data: unknown = ready) {
  state.data = data
  mounted = mountWidget("mnemo.usage-summary", { columns, rows })
  return mounted.container
}

describe("UsageSummaryWidget", () => {
  it("lists all six rows at 1x2", () => {
    const view = show(1, 2)
    expect(view.textContent).toContain("Launches")
    expect(view.textContent).toContain("1,234")
    expect(view.textContent?.split("LabelWithPeriod").length).toBe(5)
    expect(view.querySelectorAll("p").length).toBe(0)
  })

  it("leads with the headline as a number and five rows beside it at 2x1", () => {
    const view = show(2, 1)
    expect(view.querySelectorAll("p").length).toBe(2)
    expect(view.textContent).toContain("NotesCreated")
    expect(view.textContent).toContain("1,234")
  })

  it("stacks the same at 2x2", () => {
    const view = show(2, 2)
    expect(view.textContent).toContain("1,234")
    expect(view.textContent).toContain("Launches")
  })

  it("shows zero as a bare 0 for an unused area", () => {
    expect(show(1, 2).textContent).toContain("0")
  })

  it("paints a loading state and an error with a retry", () => {
    expect(show(1, 2, { ...ready, state: "loading" }).querySelector("[data-slot=skeleton]")).not.toBeNull()
    mounted?.unmount()
    expect(show(1, 2, { ...ready, state: "error" }).textContent).toContain("Retry")
  })
})
