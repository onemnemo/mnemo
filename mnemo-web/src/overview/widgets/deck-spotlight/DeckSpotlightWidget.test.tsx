// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { mountWidget, type Mounted } from "../test-mount"

const state = vi.hoisted(() => ({ result: null as unknown }))

vi.mock("@/flashcards/api", () => ({ useDecksQuery: () => state.result }))

const deck = (id: string, due: number) => ({
  id,
  name: `Deck ${id}`,
  icon: null,
  totalCards: 120,
  dueCounts: { new: 2, learning: 1, due, total: 3 + due },
})

const ok = (decks: unknown[]) => ({ isPending: false, isError: false, data: decks, refetch: () => {} })

let mounted: Mounted | undefined
afterEach(() => mounted?.unmount())

function show(columns: number, rows: number, result: unknown, settings?: Record<string, string>) {
  state.result = result
  mounted = mountWidget("mnemo.deck-spotlight", { columns, rows }, { settings })
  return mounted.container
}

describe("DeckSpotlightWidget", () => {
  it("shows the name, the count and the bar at 1x1 without the legend", () => {
    const view = show(1, 1, ok([deck("a", 9)]))
    expect(view.textContent).toContain("Deck a")
    expect(view.textContent).toContain("12")
    expect(view.textContent).not.toContain("CountNew")
  })

  it("adds the legend at 2x1", () => {
    const view = show(2, 1, ok([deck("a", 9)]))
    expect(view.textContent).toContain("CountNew")
    expect(view.textContent).toContain("CardsWaiting")
    expect(view.textContent).not.toContain("TotalCardsMany")
  })

  it("adds the legend and the size of the deck at 1x2", () => {
    const view = show(1, 2, ok([deck("a", 9)]))
    expect(view.textContent).toContain("CountReview")
    expect(view.textContent).toContain("TotalCardsMany")
  })

  it("follows the configured deck and falls back to the first", () => {
    const decks = [deck("a", 1), deck("b", 1)]
    expect(show(1, 1, ok(decks), { deck: "b" }).textContent).toContain("Deck b")
    mounted?.unmount()
    expect(show(1, 1, ok(decks), { deck: "gone" }).textContent).toContain("Deck a")
  })

  it("says it is caught up when nothing waits", () => {
    const quiet = { ...deck("a", 0), dueCounts: { new: 0, learning: 0, due: 0, total: 0 } }
    expect(show(1, 1, ok([quiet])).textContent).toContain("CaughtUpMany")
  })

  it("says so with no decks, while loading and on an error", () => {
    expect(show(1, 1, ok([])).textContent).toContain("NoDecks")
    mounted?.unmount()
    expect(show(1, 1, { isPending: true, isError: false }).querySelector("[data-slot=skeleton]")).not.toBeNull()
    mounted?.unmount()
    expect(show(1, 1, { isPending: false, isError: true, refetch: () => {} }).textContent).toContain("Retry")
  })
})
