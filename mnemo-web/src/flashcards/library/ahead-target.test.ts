import { describe, expect, it } from "vitest"

import type { DeckForecastDto, DeckSummaryDto } from "@/api/types"

import { aheadOptions, NO_AHEAD } from "./ahead-target"

const deck = (id: string, name: string, icon: string | null = null) => ({ id, name, icon }) as DeckSummaryDto
const forecast = (deckId: string, due: number[]): DeckForecastDto => ({
  deckId,
  days: due.map((count) => ({ day: "2026-11-23", due: count, new: 0 })),
})

describe("aheadOptions", () => {
  const decks = [deck("a", "Anatomy", "x"), deck("b", "Biology")]

  it("lists each window's decks on its own, busiest first", () => {
    const options = aheadOptions([forecast("a", [0, 5, 0, 0, 0, 0, 0, 0]), forecast("b", [0, 0, 0, 1, 0, 9, 0, 0])], decks)

    expect(options.three).toEqual([{ deckId: "a", deckName: "Anatomy", icon: "x", count: 5 }, { deckId: "b", deckName: "Biology", icon: null, count: 1 }])
    expect(options.seven.map((choice) => choice.deckId)).toEqual(["b", "a"])
    expect(options.seven[0]!.count).toBe(10)
  })

  it("sums tomorrow and the week across every deck", () => {
    const options = aheadOptions([forecast("a", [9, 5, 1, 0, 0, 0, 0, 0]), forecast("b", [0, 2, 0, 0, 0, 0, 0, 3])], decks)

    expect(options.tomorrow).toBe(7)
    expect(options.week).toBe(11)
  })

  it("keeps the top three decks per window and drops decks with nothing coming", () => {
    const many = ["a", "b", "c", "d", "e"].map((id) => deck(id, id))
    const options = aheadOptions([forecast("a", [0, 1]), forecast("b", [0, 4]), forecast("c", [0, 3]), forecast("d", [0, 2]), forecast("e", [0, 0])], many)

    expect(options.three.map((choice) => choice.deckId)).toEqual(["b", "c", "d"])
  })

  it("leaves a window empty when no deck has cards in it", () => {
    const options = aheadOptions([forecast("a", [4, 0, 0, 0, 0, 0, 2, 0])], decks)

    expect(options.three).toEqual([])
    expect(options.seven[0]?.count).toBe(2)
  })

  it("is empty when the data is not in yet or the deck is gone", () => {
    expect(aheadOptions(undefined, decks)).toEqual(NO_AHEAD)
    expect(aheadOptions([forecast("a", [0, 2])], undefined)).toEqual(NO_AHEAD)
    expect(aheadOptions([forecast("zzz", [0, 8])], decks)).toEqual(NO_AHEAD)
  })
})
