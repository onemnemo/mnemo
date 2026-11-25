// @vitest-environment jsdom

import { act } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"
import type { TodayData } from "./useToday"

const state = vi.hoisted(() => ({ data: null as unknown, run: vi.fn(), openImport: vi.fn() }))

vi.mock("@/components/shell/palette/useCommandRunner", () => ({
  useCommandRunner: () => ({ run: state.run, due: 0, choices: () => [] }),
}))
vi.mock("@/library/transfer", () => ({ openImport: state.openImport }))

vi.mock("./useToday", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./useToday")>()),
  useToday: () => state.data,
}))

const ready: TodayData = {
  state: "ready",
  counts: { new: 2, learning: 4, due: 9, total: 15 },
  cards: 120,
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

  describe("with cards but none due", () => {
    const caughtUp = { ...ready, counts: { new: 0, learning: 0, due: 0, total: 0 }, decks: [] }

    it.each([
      [4, 1],
      [1, 1],
    ])("keeps the title and the line at %ix%i", (columns, rows) => {
      const view = show(columns, rows, caughtUp)
      expect(view.textContent).toContain("DoneForToday")
      expect(view.textContent).toContain("CaughtUp")
      expect(view.textContent).not.toContain("NoCards")
    })

    it("sets the title beside a target icon with no check mark", () => {
      const view = show(4, 1, caughtUp)
      expect(view.querySelector("p svg")).not.toBeNull()
      expect(view.innerHTML).not.toContain("circle-check")
      expect(view.querySelector("p svg")?.getAttribute("class") ?? "").toContain("lucide-target")
    })
  })

  describe("with no cards at all", () => {
    const none = { ...ready, counts: { new: 0, learning: 0, due: 0, total: 0 }, cards: 0, decks: [] }

    it("says so and offers a new deck and an import on a wide tile", () => {
      state.run.mockClear()
      state.openImport.mockClear()
      const view = show(4, 1, none)
      expect(view.textContent).toContain("NoCards")
      expect(view.textContent).not.toContain("DoneForToday")
      const [deck, importing] = [...view.querySelectorAll("button")]
      expect(deck.textContent).toContain("NewDeck")
      expect(importing.textContent).toContain("Import")
      act(() => {
        deck.click()
        importing.click()
      })
      expect(state.run).toHaveBeenCalledWith("new-deck")
      expect(state.openImport).toHaveBeenCalledWith("decks")
    })

    it.each(["loading", "error"] as const)("does not claim there are no cards while %s", (phase) => {
      expect(show(4, 1, { ...none, state: phase }).textContent).not.toContain("NoCards")
    })

    it("offers the new deck button on a one column tile", () => {
      const view = show(1, 1, none)
      expect(view.textContent).toContain("NoCards")
      expect(view.querySelectorAll("button").length).toBe(1)
    })
  })

  it("paints a loading state", () => {
    expect(show(2, 1, { ...ready, state: "loading" }).querySelector("[data-slot=skeleton]")).not.toBeNull()
  })

  it("offers a retry on an error", () => {
    expect(show(2, 1, { ...ready, state: "error" }).textContent).toContain("Retry")
  })
})
