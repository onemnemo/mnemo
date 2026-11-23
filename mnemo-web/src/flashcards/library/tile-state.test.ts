import { describe, expect, it } from "vitest"

import type { DeckSummaryDto, ForecastDayDto } from "@/api/types"

import { tileState, weekBarHeight, weekdayLabel } from "./tile-state"

function deck(over: Partial<DeckSummaryDto> & { counts?: [number, number, number] }): DeckSummaryDto {
  const [fresh, learning, due] = over.counts ?? [0, 0, 0]
  return {
    id: "d",
    name: "Deck",
    totalCards: 10,
    lastStudied: "2026-11-20T10:00:00Z",
    dueCounts: { new: fresh, learning, due, total: fresh + learning + due },
    ...over,
  } as DeckSummaryDto
}

const week = (dues: number[]): ForecastDayDto[] =>
  dues.map((due, i) => ({ day: `2026-11-${String(23 + i).padStart(2, "0")}`, due, new: 0 }))

describe("tileState", () => {
  it("counts learning with review as the reviews due", () => {
    expect(tileState(deck({ counts: [6, 14, 3] }), undefined)).toMatchObject({ status: "due", reviews: 17, fresh: 6 })
  })

  it("is new when only new cards are left and the deck has been studied", () => {
    expect(tileState(deck({ counts: [20, 0, 0] }), undefined).status).toBe("new")
  })

  it("is never for a deck that was not opened yet", () => {
    expect(tileState(deck({ counts: [3, 0, 0], lastStudied: null }), undefined).status).toBe("never")
  })

  it("is done with the next day with reviews, skipping today", () => {
    const state = tileState(deck({}), week([4, 0, 0, 12, 3, 0, 5]))
    expect(state).toMatchObject({ status: "done", nextDay: "2026-11-26" })
  })

  it("has no next day when nothing is scheduled in the window or the forecast is missing", () => {
    expect(tileState(deck({}), week([0, 0, 0, 0, 0, 0, 0])).nextDay).toBeNull()
    expect(tileState(deck({}), undefined).nextDay).toBeNull()
  })

  it("is empty for a deck with no cards", () => {
    expect(tileState(deck({ totalCards: 0 }), undefined).status).toBe("empty")
  })
})

describe("weekdayLabel", () => {
  it("names the UTC day, not the local one", () => {
    expect(weekdayLabel("2026-11-26", "en", "short")).toBe("Thu")
    expect(weekdayLabel("2026-11-23", "en", "narrow")).toBe("M")
  })
})

describe("weekBarHeight", () => {
  it("scales by square root with a floor, and draws nothing for zero", () => {
    expect(weekBarHeight(0, 10, 36)).toBe(0)
    expect(weekBarHeight(10, 10, 36)).toBe(36)
    expect(weekBarHeight(1, 100, 36)).toBe(4)
    expect(weekBarHeight(25, 100, 36)).toBe(18)
  })
})
