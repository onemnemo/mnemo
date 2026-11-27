import { describe, expect, it } from "vitest"

import type { ForecastDayDto } from "@/api/types"

import { aheadCounts, studyMenuItems } from "./study-menu"

const day = (due: number): ForecastDayDto => ({ day: "2026-11-23", due, new: 0 })

describe("aheadCounts", () => {
  it("leaves today out and sums the next three and seven days", () => {
    const days = [day(50), day(1), day(2), day(4), day(8), day(16), day(32), day(64), day(128)]

    expect(aheadCounts(days)).toEqual({ ahead3: 7, ahead7: 127 })
  })

  it("is unknown rather than zero while the forecast loads", () => {
    expect(aheadCounts(undefined)).toEqual({ ahead3: null, ahead7: null })
  })

  it("counts a short forecast as far as it goes", () => {
    expect(aheadCounts([day(9), day(3)])).toEqual({ ahead3: 3, ahead7: 3 })
  })
})

describe("studyMenuItems", () => {
  const ahead = { ahead3: 4, ahead7: 9 }
  const find = (items: ReturnType<typeof studyMenuItems>, id: string) => items.find((item) => item.id === id)!

  it("routes each item to its session", () => {
    const items = studyMenuItems("d1", 5, 40, ahead)
    expect(find(items, "ahead3").route).toEqual(["flashcard-session", "d1", "ahead", "3"])
    expect(find(items, "test").route).toEqual(["flashcard-test", "d1"])
  })

  it("disables an item only for a known zero", () => {
    const items = studyMenuItems("d1", 0, 0, { ahead3: 0, ahead7: null })
    expect(find(items, "review").disabled).toBe(true)
    expect(find(items, "ahead3").disabled).toBe(true)
    expect(find(items, "ahead7").disabled).toBe(false)
    expect(find(items, "cram-all").disabled).toBe(true)
    expect(find(items, "test").disabled).toBe(true)
  })
})
