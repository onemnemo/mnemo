import { describe, expect, it } from "vitest"

import type { DeckForecastDto, DeckSummaryDto } from "@/api/types"

import { bestAheadDecks } from "./ahead-target"

const deck = (id: string, name: string) => ({ id, name }) as DeckSummaryDto
const forecast = (deckId: string, due: number[]): DeckForecastDto => ({
  deckId,
  days: due.map((count) => ({ day: "2026-11-23", due: count, new: 0 })),
})

describe("bestAheadDecks", () => {
  const decks = [deck("a", "Anatomy"), deck("b", "Biology")]

  it("picks the busiest deck for each window on its own", () => {
    const targets = bestAheadDecks([forecast("a", [0, 5, 0, 0, 0, 0, 0, 0]), forecast("b", [0, 0, 0, 1, 0, 9, 0, 0])], decks)

    expect(targets.three).toEqual({ deckId: "a", deckName: "Anatomy", count: 5 })
    expect(targets.seven).toEqual({ deckId: "b", deckName: "Biology", count: 10 })
  })

  it("leaves a window empty when no deck has cards in it", () => {
    const targets = bestAheadDecks([forecast("a", [4, 0, 0, 0, 0, 0, 2, 0])], decks)

    expect(targets.three).toBeNull()
    expect(targets.seven?.count).toBe(2)
  })

  it("is empty when the data is not in yet or the deck is gone", () => {
    expect(bestAheadDecks(undefined, decks)).toEqual({ three: null, seven: null })
    expect(bestAheadDecks([forecast("a", [0, 2])], undefined)).toEqual({ three: null, seven: null })
    expect(bestAheadDecks([forecast("zzz", [0, 8])], decks)).toEqual({ three: null, seven: null })
  })
})
