import { describe, expect, it } from "vitest"

import type { CardDto, CardPageDto } from "@/api/types"

import { nextCardOffset, questionParts } from "./deck-cards"

const card = (patch: Partial<CardDto>) => ({ type: "classic", front: "", back: "", ...patch }) as CardDto

const page = (count: number, totalCount: number): CardPageDto => ({
  items: Array.from({ length: count }, () => ({}) as CardPageDto["items"][number]),
  totalCount,
  offset: 0,
  limit: 50,
})

describe("questionParts", () => {
  it("keeps a plain question as one piece", () => {
    expect(questionParts(card({ front: "What is ATP?" }))).toEqual([{ kind: "text", value: "What is ATP?" }])
  })

  it("turns every masked gap of a cloze card into its own part", () => {
    const parts = questionParts(card({ type: "cloze", front: "[…] are the monomers of […]." }))
    expect(parts.map((part) => part.kind)).toEqual(["gap", "text", "gap", "text"])
  })

  it("masks a deletion the stored front still carries", () => {
    const parts = questionParts(card({ type: "cloze", front: "Monosaccharides are {{c1::sugars}}." }))
    expect(parts).toEqual([
      { kind: "text", value: "Monosaccharides are " },
      { kind: "gap" },
      { kind: "text", value: "." },
    ])
  })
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
