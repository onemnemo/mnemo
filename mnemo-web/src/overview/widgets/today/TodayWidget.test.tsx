// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"
import type { TodayData } from "./useToday"

const state = vi.hoisted(() => ({ data: null as unknown }))

vi.mock("./useToday", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./useToday")>()),
  useToday: () => state.data,
}))

const ready: TodayData = {
  state: "ready",
  counts: { new: 2, learning: 4, due: 9, total: 15 },
  decks: [
    { id: "a", name: "Respiration", icon: null, waiting: 9 },
    { id: "b", name: "Light reactions", icon: null, waiting: 6 },
  ],
  retry: () => {},
}

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, rows: number, data: TodayData = ready) {
  state.data = data
  mounted = mountWidget("mnemo.today", { columns, rows })
  return mounted.container
}

describe("TodayWidget", () => {
  it.each([
    [4, 1],
    [2, 1],
  ])("draws the strip with the count and the button at %ix%i", (columns, rows) => {
    const view = show(columns, rows)
    expect(view.textContent).toContain("15")
    expect(view.textContent).toContain("CardsDueToday")
    expect(view.textContent).toContain("Study")
    expect(view.textContent).not.toContain("WhereTheWorkIs")
  })

  it("adds the deck list on a tall wide tile", () => {
    const view = show(2, 2)
    expect(view.textContent).toContain("WhereTheWorkIs")
    expect(view.querySelectorAll("button[title]").length).toBe(2)
  })

  it.each([
    [1, 1, false],
    [1, 2, true],
  ])("stacks under a heading at %ix%i", (columns, rows, decks) => {
    const view = show(columns, rows)
    expect(view.textContent).toContain("Title")
    expect(view.textContent).toContain("Due")
    expect(view.textContent).toContain("WhereTheWorkIs".repeat(decks ? 1 : 0))
    expect(view.querySelector("button[title]") !== null).toBe(decks)
  })

  it("says it is done when nothing is waiting", () => {
    const empty = { ...ready, counts: { new: 0, learning: 0, due: 0, total: 0 }, decks: [] }
    expect(show(4, 1, empty).textContent).toContain("DoneForToday")
    mounted?.unmount()
    expect(show(1, 1, empty).textContent).toContain("DoneForToday")
  })

  it("paints a loading state", () => {
    expect(show(2, 1, { ...ready, state: "loading" }).querySelector("[data-slot=skeleton]")).not.toBeNull()
  })

  it("offers a retry on an error", () => {
    expect(show(2, 1, { ...ready, state: "error" }).textContent).toContain("Retry")
  })
})
