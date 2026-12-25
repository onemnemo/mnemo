import { describe, expect, it } from "vitest"

import { addDays, addMonths, monthGrid, parseTypedDate, parseTypedTime, shiftMonth, todayOf, weekStartOf, withDay, withEnd, withTime, withTyped } from "./date-edit"
import { formatDateCell } from "./format"

describe("monthGrid", () => {
  it("lays out six weeks from the locale's first weekday", () => {
    // December 2026 starts on a Tuesday.
    const monday = monthGrid(2026, 12, 1)
    expect(monday).toHaveLength(42)
    expect(monday[0]).toEqual({ iso: "2026-11-30", day: 30, inMonth: false })
    expect(monday[1]).toEqual({ iso: "2026-12-01", day: 1, inMonth: true })
    expect(monday[31]).toEqual({ iso: "2026-12-31", day: 31, inMonth: true })
    expect(monday[32]).toEqual({ iso: "2027-01-01", day: 1, inMonth: false })
    expect(monthGrid(2026, 12, 0)[2].iso).toBe("2026-12-01")
  })

  it("moves months across years", () => {
    expect(shiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 })
    expect(shiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 })
    expect(todayOf(new Date(2026, 11, 31, 23, 30))).toBe("2026-12-31")
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29")
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28")
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15")
  })

  it("starts the week on Monday in Norway and on Sunday in the US", () => {
    expect(weekStartOf("nb-NO")).toBe(1)
    expect(weekStartOf("en-US")).toBe(0)
  })
})

describe("parseTypedTime", () => {
  it("reads back the time as each app language writes it", () => {
    for (const locale of ["en", "de", "es", "ja", "nb"]) {
      for (const hour12 of [true, false]) {
        const text = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", hour12, timeZone: "UTC" }).format(new Date(Date.UTC(2026, 0, 1, 18, 30)))
        expect(parseTypedTime(text, locale), `${locale} ${text}`).toBe("18:30")
      }
    }
    expect(parseTypedTime("午前9:05", "ja")).toBe("09:05")
    expect(parseTypedTime("12:00 a. m.", "es")).toBe("00:00")
  })
})

describe("dates with dots", () => {
  it.each(["en", "nb-NO", "de", "ja"])("are day first in %s", (locale) => {
    expect(parseTypedDate("03.04.2026", locale)).toEqual({ day: "2026-04-03", time: null })
    expect(parseTypedDate("24. 12. 2026", locale)).toEqual({ day: "2026-12-24", time: null })
    expect(parseTypedDate("24.12.26 15:00", locale)).toEqual({ day: "2026-12-24", time: "15:00" })
  })

  it("do not change the order of other dates", () => {
    expect(parseTypedDate("3/4/2026", "en")).toEqual({ day: "2026-03-04", time: null })
    expect(parseTypedDate("2026.04.03", "en")).toEqual({ day: "2026-04-03", time: null })
  })
})

describe("parseTypedDate", () => {
  it("reads ISO dates in any locale", () => {
    expect(parseTypedDate("2026-12-05", "de-DE")).toEqual({ day: "2026-12-05", time: null })
    expect(parseTypedDate("2026-12-05 14:30", "en-US")).toEqual({ day: "2026-12-05", time: "14:30" })
  })

  it("reads the locale's numeric date order", () => {
    expect(parseTypedDate("5.12.2026", "de-DE")).toEqual({ day: "2026-12-05", time: null })
    expect(parseTypedDate("12/5/2026", "en-US")).toEqual({ day: "2026-12-05", time: null })
    expect(parseTypedDate("5/12/26", "en-GB")).toEqual({ day: "2026-12-05", time: null })
    expect(parseTypedDate("12/5/2026 9:15 pm", "en-US")).toEqual({ day: "2026-12-05", time: "21:15" })
  })

  it("refuses days that do not exist and text that is not a date", () => {
    expect(parseTypedDate("2026-02-30", "en-US")).toBeNull()
    expect(parseTypedDate("tomorrow", "en-US")).toBeNull()
    expect(parseTypedDate("2026-12-05 25:00", "en-US")).toBeNull()
  })

  it("reads 24 and 12 hour times", () => {
    expect(parseTypedTime("7:05")).toBe("07:05")
    expect(parseTypedTime("12 am")).toBe("00:00")
    expect(parseTypedTime("12:30 p.m.")).toBe("12:30")
    expect(parseTypedTime("13 pm")).toBeNull()
    expect(parseTypedTime("7")).toBeNull()
  })
})

describe("date writes", () => {
  it("keeps the time and unknown keys when a day is picked, and swaps an end that comes first", () => {
    const value = { start: "2026-12-05T09:00", end: "2026-12-07T10:00", extra: { note: 1 } }
    expect(withDay(value, "start", "2026-12-06")).toEqual({ ...value, start: "2026-12-06T09:00" })
    expect(withDay(value, "end", "2026-12-01")).toEqual({ ...value, start: "2026-12-01T10:00", end: "2026-12-05T09:00" })
    expect(withDay(null, "start", "2026-12-05")).toEqual({ start: "2026-12-05" })
  })

  it("starts a range where the value starts and drops it again", () => {
    expect(withEnd({ start: "2026-12-05" }, true)).toEqual({ start: "2026-12-05", end: "2026-12-05" })
    expect(withEnd({ start: "2026-12-05", end: "2026-12-09" }, false)).toEqual({ start: "2026-12-05" })
  })

  it("adds 9:00 to both ends and drops the time and zone when it goes off", () => {
    expect(withTime({ start: "2026-12-05", end: "2026-12-06" }, true)).toEqual({ start: "2026-12-05T09:00", end: "2026-12-06T09:00" })
    expect(withTime({ start: "2026-12-05T14:00", tz: "Europe/Oslo" }, false)).toEqual({ start: "2026-12-05" })
  })

  it("lets the start decide whether a typed value has a time", () => {
    expect(withTyped(null, "start", "2026-12-05", "14:00")).toEqual({ start: "2026-12-05T14:00" })
    expect(withTyped({ start: "2026-12-05", end: "2026-12-09" }, "start", "2026-12-06", "08:00")).toEqual({ start: "2026-12-06T08:00", end: "2026-12-09T08:00" })
    expect(withTyped({ start: "2026-12-05", end: "2026-12-09" }, "end", "2026-12-10", "08:00")).toEqual({ start: "2026-12-05", end: "2026-12-10" })
    expect(withTyped({ start: "2026-12-05T10:00", end: "2026-12-09T11:00" }, "end", "2026-12-01", null)).toEqual({ start: "2026-12-01T11:00", end: "2026-12-05T10:00" })
  })
})

describe("dates written with the month's name", () => {
  const cases: [string, string, string, string | null][] = [
    ["en", "Dec 24, 2026", "2026-12-24", null],
    ["en", "December 24, 2026", "2026-12-24", null],
    ["en", "Dec 24, 2026, 3:00 PM", "2026-12-24", "15:00"],
    ["es", "24 dic 2026, 15:00", "2026-12-24", "15:00"],
    ["es", "3 sept 2026", "2026-09-03", null],
    ["nb-NO", "24. des. 2026", "2026-12-24", null],
    ["nb-NO", "1. mai 2026, 00:00", "2026-05-01", "00:00"],
    ["de", "24. Dez. 2026", "2026-12-24", null],
    ["de", "24.12.2026, 15:00", "2026-12-24", "15:00"],
    ["ja", "2026/12/24 15:00", "2026-12-24", "15:00"],
    ["nb-NO", "24 Dec 2026", "2026-12-24", null],
  ]
  it.each(cases)("reads %s %s", (locale, text, day, time) => {
    expect(parseTypedDate(text, locale)).toEqual({ day, time })
  })

  it.each(["Foo 24, 2026", "Feb 30, 2026", "Dec 2026"])("refuses %s", (text) => {
    expect(parseTypedDate(text, "en")).toBeNull()
  })

  it.each(["en", "de", "es", "ja", "nb-NO"])("reads back every month a %s cell shows", (locale) => {
    for (let month = 1; month <= 12; month++) {
      const start = `2026-${String(month).padStart(2, "0")}-07`
      expect(parseTypedDate(formatDateCell({ start }, locale), locale)).toEqual({ day: start, time: null })
      expect(parseTypedDate(formatDateCell({ start: `${start}T18:30` }, locale), locale)).toEqual({ day: start, time: "18:30" })
    }
  })
})
