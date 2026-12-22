import { describe, expect, it } from "vitest"

import { formatDeleted } from "./deleted-date"

const TZ = "UTC"
const NOW = Date.UTC(2026, 10, 19, 15, 0)

function at(day: number, hour = 9, minute = 12, month = 10, yearValue = 2026) {
  return new Date(Date.UTC(yearValue, month, day, hour, minute)).toISOString()
}

describe("formatDeleted", () => {
  it("reads today with the local time", () => {
    expect(formatDeleted(at(19), NOW, "en-GB", TZ)).toBe("Today 09:12")
  })

  it("writes the time on the clock of the language, as other dates do", () => {
    const plain = (text: string) => text.replace(/\s/g, " ")
    expect(plain(formatDeleted(at(19, 21, 5), NOW + 7 * 3600_000, "en", TZ))).toBe("Today 9:05 PM")
    expect(plain(formatDeleted(at(19), NOW, "en-US", TZ))).toBe("Today 9:12 AM")
    expect(formatDeleted(at(19, 21, 5), NOW + 7 * 3600_000, "de", TZ)).toBe("Heute 21:05")
  })

  it("reads the day before as Yesterday with no time", () => {
    expect(formatDeleted(at(18, 23, 59), NOW, "en-GB", TZ)).toBe("Yesterday")
  })

  it("switches on the calendar day, not on 24 hours", () => {
    const justAfterMidnight = Date.UTC(2026, 10, 19, 0, 5)
    expect(formatDeleted(at(18, 23, 50), justAfterMidnight, "en-GB", TZ)).toBe("Yesterday")
    expect(formatDeleted(at(19, 0, 1), justAfterMidnight, "en-GB", TZ)).toBe("Today 00:01")
  })

  it("falls back to a short date from two days back", () => {
    expect(formatDeleted(at(12), NOW, "en-US", TZ)).toBe("Nov 12")
  })

  it("adds the year only when it is not this year", () => {
    expect(formatDeleted(at(12, 9, 12, 10, 2025), NOW, "en-US", TZ)).toBe("Nov 12, 2025")
  })

  it("follows the language for the words and the order", () => {
    expect(formatDeleted(at(18), NOW, "nb", TZ)).toBe("I går")
    expect(formatDeleted(at(18), NOW, "de", TZ)).toBe("Gestern")
    expect(formatDeleted(at(12), NOW, "de", TZ)).toBe("12. Nov.")
  })

  it("treats a time ahead of now as today", () => {
    expect(formatDeleted(at(19, 18, 0), NOW, "en-GB", TZ)).toBe("Today 18:00")
  })

  it("returns nothing for a value that is not a date", () => {
    expect(formatDeleted("later", NOW, "en-GB", TZ)).toBe("")
  })
})
