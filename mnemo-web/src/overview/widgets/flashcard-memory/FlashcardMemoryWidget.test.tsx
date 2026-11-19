// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"

const state = vi.hoisted(() => ({ data: null as unknown }))

vi.mock("./useFlashcardMemory", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./useFlashcardMemory")>()),
  useFlashcardMemory: () => state.data,
}))

const ready = {
  state: "ready",
  retentionPercent: 88,
  trend: [80, 82, null, 85, 88],
  trendDeckName: "Respiration",
  trendDelta: 3.5,
  trendDays: 14,
  retry: () => {},
}

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, rows: number, data: unknown = ready) {
  state.data = data
  mounted = mountWidget("mnemo.flashcard-memory", { columns, rows })
  return mounted.container
}

describe("FlashcardMemoryWidget", () => {
  it("leads with the percentage, a quiet trend and the window at 1x1", () => {
    const view = show(1, 1)
    expect(view.textContent).toContain("88%")
    expect(view.textContent).toContain("WindowDays")
    expect(view.querySelector("polyline")).not.toBeNull()
    expect(view.textContent).not.toContain("TrendFormat")
  })

  it("adds the direction line at 2x1 without the deck name", () => {
    const view = show(2, 1)
    expect(view.textContent).toContain("TrendFormat")
    expect(view.textContent).not.toContain("Respiration")
  })

  it("names the deck the trend follows at 2x2", () => {
    const view = show(2, 2)
    expect(view.textContent).toContain("Respiration")
    expect(view.textContent).toContain("88%")
  })

  it("says there is nothing to measure before the first review", () => {
    expect(show(2, 1, { ...ready, state: "empty" }).textContent).toContain("EmptyState")
  })

  it("paints a loading state and an error with a retry", () => {
    expect(show(1, 1, { ...ready, state: "loading" }).querySelector("[data-slot=skeleton]")).not.toBeNull()
    mounted?.unmount()
    expect(show(1, 1, { ...ready, state: "error" }).textContent).toContain("Retry")
  })
})
