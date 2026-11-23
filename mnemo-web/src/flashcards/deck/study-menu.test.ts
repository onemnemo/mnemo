import { describe, expect, it } from "vitest"

import type { ForecastDayDto } from "@/api/types"

import { aheadByLabel, aheadCounts, isEmpty } from "./study-menu"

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

describe("aheadByLabel", () => {
  const monday = new Date(2026, 10, 23, 15, 0)

  it("names the weekday inside the week", () => {
    expect(aheadByLabel(3, "en", monday)).toBe("Thursday")
  })

  it("adds the date from the seventh day, when the weekday alone would repeat today's", () => {
    expect(aheadByLabel(7, "en", monday)).toBe("Monday, November 30")
  })

  it("follows the interface language", () => {
    expect(aheadByLabel(3, "de", monday)).toBe("Donnerstag")
  })

  it("falls back to English for a locale the runtime rejects", () => {
    expect(aheadByLabel(3, "not a locale", monday)).toBe("Thursday")
  })
})

describe("isEmpty", () => {
  it("is true only for a known zero", () => {
    expect(isEmpty(0)).toBe(true)
    expect(isEmpty(null)).toBe(false)
    expect(isEmpty(4)).toBe(false)
  })
})
