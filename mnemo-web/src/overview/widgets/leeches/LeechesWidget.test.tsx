// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"
import { leechRowCount } from "./layout"

const state = vi.hoisted(() => ({ data: null as unknown }))

vi.mock("./useLeeches", () => ({ useLeeches: () => state.data }))
vi.mock("@/flashcards/deck/cards", () => ({ frontPreview: (front: string) => front }))

const rows = Array.from({ length: 8 }, (_, index) => ({
  cardId: `c${index}`,
  deckId: "d1",
  deckName: "Deck",
  front: `Card ${index}`,
  lapses: 9 - index,
}))

const ready = { state: "ready", rows, total: 23, retry: () => {} }

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, rowSpan: number, data: unknown = ready) {
  state.data = data
  mounted = mountWidget("mnemo.leeches", { columns, rows: rowSpan })
  return mounted.container
}

describe("LeechesWidget", () => {
  it("draws four rows at 2x1 with the total in the head", () => {
    const view = show(2, 1)
    expect(view.querySelectorAll("button[title]").length).toBe(4)
    expect(view.textContent).toContain("23")
  })

  it.each([
    [2, 2],
    [1, 2],
  ])("draws eight rows at %ix%i", (columns, rowSpan) => {
    expect(show(columns, rowSpan).querySelectorAll("button[title]").length).toBe(8)
  })

  it("lays eight rows in two columns at 4x1", () => {
    const view = show(4, 1)
    expect(view.querySelectorAll("button[title]").length).toBe(8)
    expect(view.querySelector(".grid-rows-4")).not.toBeNull()
  })

  it("counts the rows a tile has room for", () => {
    expect(leechRowCount(1)).toBe(4)
    expect(leechRowCount(2)).toBe(8)
  })

  it("celebrates an empty list", () => {
    expect(show(2, 1, { ...ready, state: "empty", rows: [], total: 0 }).textContent).toContain("EmptyState")
  })

  it("paints a loading state and an error with a retry", () => {
    expect(show(2, 1, { ...ready, state: "loading" }).querySelector("[data-slot=skeleton]")).not.toBeNull()
    mounted?.unmount()
    expect(show(2, 1, { ...ready, state: "error" }).textContent).toContain("Retry")
  })
})
