// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"

const state = vi.hoisted(() => ({ data: null as unknown }))

vi.mock("./useFlashcardTests", () => ({ useFlashcardTests: () => state.data }))

const ready = {
  state: "ready",
  deckName: "Respiration",
  latestPercent: 84,
  bestPercent: 92,
  trend: "up",
  deltaPercent: 6,
  scores: [70, 78, 84],
  retry: () => {},
}

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, rows: number, data: unknown = ready) {
  state.data = data
  mounted = mountWidget("mnemo.flashcard-tests", { columns, rows })
  return mounted.container
}

describe("FlashcardTestsWidget", () => {
  it("shows the score, the movement and the best with no chart at 1x1", () => {
    const view = show(1, 1)
    expect(view.textContent).toContain("84%")
    expect(view.textContent).toContain("▲ 6%")
    expect(view.textContent).toContain("BestScoreFormat")
    expect(view.textContent).toContain("Respiration")
    expect(view.querySelector("polyline")).toBeNull()
  })

  it.each([
    [2, 1],
    [2, 2],
  ])("draws the recent scores beside it at %ix%i", (columns, rows) => {
    expect(show(columns, rows).querySelector("polyline")).not.toBeNull()
  })

  it("marks a first attempt with a dash and draws no line", () => {
    const view = show(2, 1, { ...ready, trend: "none", scores: [84] })
    expect(view.textContent).toContain("—")
    expect(view.querySelector("polyline")).toBeNull()
  })

  it("colours a fall in the danger tone", () => {
    expect(show(2, 1, { ...ready, trend: "down" }).querySelector(".text-danger")).not.toBeNull()
  })

  it("says so before any test has been taken", () => {
    expect(show(2, 1, { ...ready, state: "empty" }).textContent).toContain("EmptyState")
  })

  it("paints a loading state and an error with a retry", () => {
    expect(show(2, 1, { ...ready, state: "loading" }).querySelector("[data-slot=skeleton]")).not.toBeNull()
    mounted?.unmount()
    expect(show(2, 1, { ...ready, state: "error" }).textContent).toContain("Retry")
  })
})
