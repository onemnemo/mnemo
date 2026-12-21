import { describe, expect, it } from "vitest"

import type { PropertyConfig } from "../model/schema"
import { dateFormatChoices, formatDateCell, formatNumberCell } from "./format"

describe("formatNumberCell", () => {
  it("writes a plain number and a formatted one", () => {
    expect(formatNumberCell(1250.5, undefined, "en")).toBe("1250.5")
    expect(formatNumberCell(0.1 + 0.2, { format: "separators" }, "en")).toBe("0.3")
    expect(formatNumberCell(100.1 * 3, { format: "separators" }, "en")).toBe("300.3")
    expect(formatNumberCell(123456789012.25, { format: "separators" }, "en")).toBe("123,456,789,012.25")
  })

  it("leaves out the digits arithmetic adds, and keeps every digit of a whole number", () => {
    expect(formatNumberCell(-31.80000000000001, undefined, "en")).toBe("-31.8")
    expect(formatNumberCell(0.1 + 0.2, { format: "percent" }, "en")).toBe("0.3%")
    expect(formatNumberCell(9007199254740991, undefined, "en")).toBe("9007199254740991")
    expect(formatNumberCell(9007199254740991, { format: "separators" }, "en")).toBe("9,007,199,254,740,991")
    expect(formatNumberCell(1e-7, undefined, "en")).toBe("1e-7")
  })

  it("groups digits in the locale with separators", () => {
    expect(formatNumberCell(1250.5, { format: "separators" }, "en")).toBe("1,250.5")
    expect(formatNumberCell(1250.5, { format: "separators" }, "de")).toBe("1.250,5")
  })

  it("adds a percent sign to the stored number", () => {
    expect(formatNumberCell(50, { format: "percent" }, "en")).toBe("50%")
  })

  it("writes a currency with its usual decimals, or the ones set", () => {
    const text = (value: number, config: PropertyConfig, locale = "en") => formatNumberCell(value, { format: "currency", ...config }, locale).replace(/\s/g, " ")
    expect(text(1250, { currency: "USD" })).toBe("$1,250.00")
    expect(text(-1250.5, { currency: "USD" })).toBe("-$1,250.50")
    expect(text(1250, { currency: "USD", decimals: 0 })).toBe("$1,250")
    expect(text(1250, { currency: "JPY" })).toBe("\u00a51,250")
    expect(text(1250.5, { currency: "EUR" }, "de")).toBe("1.250,50 \u20ac")
  })

  it("writes a unit after the number", () => {
    expect(formatNumberCell(1250.5, { format: "unit", unit: "h" }, "en")).toBe("1,250.5\u00a0h")
    expect(formatNumberCell(12, { format: "unit", unit: "km", decimals: 1 }, "nb")).toBe("12,0\u00a0km")
  })

  it("reads a currency or a unit that is missing or broken as plain", () => {
    expect(formatNumberCell(1250.5, { format: "currency" }, "en")).toBe("1250.5")
    expect(formatNumberCell(1250.5, { format: "currency", currency: "nope" }, "en")).toBe("1250.5")
    for (const unit of [" ", "0", "5th", "-h", ",5"]) expect(formatNumberCell(1250.5, { format: "unit", unit }, "en")).toBe("1250.5")
  })

  it("uses the decimal places with the default format", () => {
    expect(formatNumberCell(3, { decimals: 2 }, "en")).toBe("3.00")
    expect(formatNumberCell(3.14159, { decimals: 1 }, "nb")).toBe("3,1")
  })
})

describe("formatDateCell", () => {
  it("writes year, month and day in the ISO format, with the time", () => {
    expect(formatDateCell({ start: "2026-12-24" }, "en", undefined, "iso")).toBe("2026-12-24")
    expect(formatDateCell({ start: "2026-12-24T18:30" }, "en", false, "iso")).toBe("2026-12-24 18:30")
  })

  it("writes the long and the short date, with the time after a space", () => {
    const text = (format: "long" | "short", locale: string, start = "2026-12-24") => formatDateCell({ start }, locale, false, format)
    expect([text("long", "en"), text("long", "de"), text("long", "ja")]).toEqual(["December 24, 2026", "24. Dezember 2026", "2026\u5e7412\u670824\u65e5"])
    expect([text("short", "en"), text("short", "nb"), text("short", "ja")]).toEqual(["12/24/2026", "24.12.2026", "2026/12/24"])
    expect(text("long", "en", "2026-12-24T18:30")).toBe("December 24, 2026 18:30")
    expect(formatDateCell({ start: "2026-12-24", end: "2027-01-03" }, "en", undefined, "long", 2026)).toBe("December 24 \u2192 January 3, 2027")
    expect(formatDateCell({ start: "2026-12-24" }, "en", undefined, "short", 2026)).toBe("12/24/2026")
  })

  it("offers each way of writing a date once", () => {
    expect(dateFormatChoices("en", 2026, "iso").map((choice) => [choice.text, choice.chosen])).toEqual([
      ["Dec 22, 2026", false],
      ["December 22, 2026", false],
      ["12/22/2026", false],
      ["2026-12-22", true],
    ])
    // The German medium date is all digits. Including the short one would show it twice.
    expect(dateFormatChoices("de", 2026, "short").map((choice) => [choice.format, choice.text, choice.chosen])).toEqual([
      ["medium", "22.12.2026", true],
      ["long", "22. Dezember 2026", false],
      ["iso", "2026-12-22", false],
    ])
  })

  it("writes the medium date and a range", () => {
    expect(formatDateCell({ start: "2026-12-24", end: "2026-12-26" }, "en")).toBe("Dec 24, 2026 \u2192 Dec 26, 2026")
  })

  it("leaves this year out of the short form, in one style in every language", () => {
    const short = (start: string, locale: string) => formatDateCell({ start }, locale, false, "medium", 2026)
    expect([short("2026-12-24", "en"), short("2027-01-03", "en")]).toEqual(["Dec 24", "Jan 3, 2027"])
    expect([short("2026-12-24", "de"), short("2025-03-03", "de")]).toEqual(["24. Dez.", "3. M\u00e4rz 2025"])
    expect(short("2026-12-24T09:30", "nb")).toBe("24. des., 09:30")
    expect(formatDateCell({ start: "2026-12-24" }, "en", undefined, "iso", 2026)).toBe("2026-12-24")
  })
})
