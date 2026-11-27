import { describe, expect, it } from "vitest"

import type { CardPageDto } from "@/api/types"

import { nextCardOffset } from "./deck-cards"

const page = (count: number, totalCount: number): CardPageDto => ({
  items: Array.from({ length: count }, () => ({}) as CardPageDto["items"][number]),
  totalCount,
  offset: 0,
  limit: 50,
})

describe("nextCardOffset", () => {
  it("starts where the loaded pages end", () => {
    expect(nextCardOffset([page(50, 120), page(50, 120)])).toBe(100)
  })

  it("stops once every card is loaded", () => {
    expect(nextCardOffset([page(50, 120), page(50, 120), page(20, 120)])).toBeUndefined()
  })

  it("stops on an empty page even when the count says more", () => {
    expect(nextCardOffset([page(0, 5)])).toBeUndefined()
  })
})
