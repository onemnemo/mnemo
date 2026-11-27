import { describe, expect, it } from "vitest"

import type { TranslateFn } from "@/i18n/types"

import type { TileState } from "./tile-state"
import { tileSummary } from "./tile-summary"

const t: TranslateFn = (_ns, key, params) => (params ? `${key}:${JSON.stringify(params)}` : key)
const state = (patch: Partial<TileState>): TileState => ({ status: "due", reviews: 0, fresh: 0, nextDay: null, ...patch })

describe("tileSummary", () => {
  it("counts the reviews of a due deck through the count string", () => {
    expect(tileSummary(state({ status: "due", reviews: 5 }), t, "en")).toBe('TileSummaryDue:{"count":"5"}')
  })

  it("counts the new cards of a deck that has been studied", () => {
    expect(tileSummary(state({ status: "new", fresh: 3 }), t, "en")).toBe('TileSummaryNew:{"count":"3"}')
  })

  it("says an empty deck is empty", () => {
    expect(tileSummary(state({ status: "empty" }), t, "en")).toBe("DeckEmptyTitle")
  })

  it("names the weekday of the next reviews, or says the deck is caught up", () => {
    expect(tileSummary(state({ status: "done", nextDay: "2026-11-25" }), t, "en")).toBe("Wed TileLabelNextDue")
    expect(tileSummary(state({ status: "done" }), t, "en")).toBe("DeckCaughtUp")
  })
})
