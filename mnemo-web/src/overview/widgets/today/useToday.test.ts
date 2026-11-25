import { describe, expect, it } from "vitest"

import type { DeckSummaryDto } from "@/api/types"

import { countCards } from "./useToday"

const deck = (totalCards: number) => ({ totalCards }) as DeckSummaryDto

describe("countCards", () => {
  it("is zero for no decks and for decks that hold no card", () => {
    expect(countCards([])).toBe(0)
    expect(countCards([deck(0), deck(0)])).toBe(0)
  })

  it("adds the cards of every deck, due or not", () => {
    expect(countCards([deck(3), deck(0), deck(12)])).toBe(15)
  })
})
