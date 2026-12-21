import { describe, expect, it } from "vitest"

import type { PropertyConfig } from "../model/schema"
import { CURRENCIES } from "./currencies"
import { formatNumberCell } from "./format"
import { editableNumber, parseNumberInput, parsePropertyNumber } from "./number-input"

const value = (text: string, locale = "en") => {
  const parsed = parseNumberInput(text, locale)
  return parsed.kind === "number" ? parsed.value : parsed.kind
}

describe("parseNumberInput", () => {
  it("reads plain numbers in English", () => {
    expect(value("1250.5")).toBe(1250.5)
    expect(value("1,250.5")).toBe(1250.5)
    expect(value("-3")).toBe(-3)
    expect(value("−3")).toBe(-3)
    expect(value("1e3")).toBe(1000)
    expect(Object.is(value("-0"), 0)).toBe(true)
  })

  it("reads empty text as empty and words as invalid", () => {
    expect(value("")).toBe("empty")
    expect(value("   ")).toBe("empty")
    expect(value("abc")).toBe("invalid")
    expect(value("1.2.3")).toBe("invalid")
    expect(value("Infinity")).toBe("invalid")
  })

  it("drops a trailing percent sign", () => {
    expect(value("50%")).toBe(50)
    expect(value("50 %")).toBe(50)
  })

  it("reads the German decimal comma and dot groups", () => {
    expect(value("1,5", "de")).toBe(1.5)
    expect(value("1.250,5", "de")).toBe(1250.5)
    expect(value("1.250", "de")).toBe(1250)
    expect(value("1.5", "de")).toBe(1.5)
    expect(value("1,5.2", "de")).toBe("invalid")
  })

  it("reads space groups in Norwegian", () => {
    expect(value("1 250,5", "nb")).toBe(1250.5)
    expect(value("1 250,5", "nb")).toBe(1250.5)
    expect(value("1.5", "nb")).toBe(1.5)
  })

  it("reads Spanish and Japanese", () => {
    expect(value("2,25", "es")).toBe(2.25)
    expect(value("1,250.5", "ja")).toBe(1250.5)
    expect(value("１２３", "ja")).toBe(123)
    expect(value("１，２５０．５", "ja")).toBe(1250.5)
  })

  it("reads commas and dots that follow no grouping of the language", () => {
    expect(value("1,5")).toBe(1.5)
    expect(value("1,2,3")).toBe("invalid")
    expect(value("0.250", "de")).toBe(0.25)
    expect(value("0,250")).toBe(0.25)
  })
})

describe("editableNumber", () => {
  it.each(["en", "de", "es", "fr", "ja", "nb"])("writes what the parser reads back in %s", (locale) => {
    for (const number of [0, 4, -12.5, 1.234, 0.125, 1234, 1234.5, 1234567.891, 1e15]) {
      expect(value(editableNumber(number, locale), locale)).toBe(number)
    }
  })
})

describe("parsePropertyNumber", () => {
  const LANGUAGES = ["en", "de", "es", "fr", "ja", "nb"]
  const read = (text: string, config: PropertyConfig, locale = "en") => {
    const parsed = parsePropertyNumber(text, config, locale)
    return parsed.kind === "number" ? parsed.value : parsed.kind
  }
  const usd: PropertyConfig = { format: "currency", currency: "USD" }
  const hours: PropertyConfig = { format: "unit", unit: "h" }

  it.each(LANGUAGES)("reads every currency and unit it writes in %s", (locale) => {
    for (const config of [...CURRENCIES.map((currency) => ({ format: "currency", currency, decimals: 2 })), hours, { format: "unit", unit: "m\u00b2" }]) {
      for (const value of [1250.5, -1250.5, 0, 1234567]) expect([config, read(formatNumberCell(value, config, locale), config, locale)]).toEqual([config, value])
    }
  })

  it("takes the symbol, the short symbol or the code on either side of the number", () => {
    for (const text of ["$1,250", "1,250$", "USD 1,250", "1250 usd", "$ 1250", "1250"]) expect(read(text, usd)).toBe(1250)
    for (const text of ["-$5", "$-5", "\u2212$5", "-5 USD"]) expect(read(text, usd)).toBe(-5)
    expect(read("$5", { format: "currency", currency: "CAD" })).toBe(5)
    expect(read("\uffe5\uff11\uff12", { format: "currency", currency: "JPY" }, "ja")).toBe(12)
  })

  it("takes the unit in any case, with or without a space", () => {
    for (const text of ["12 h", "12h", "12 H", "12"]) expect(read(text, hours)).toBe(12)
    expect(read("12 \uffe5", { format: "unit", unit: "\uffe5" }, "ja")).toBe(12)
  })

  it("refuses what the property does not write", () => {
    expect(read("\u20ac5", usd)).toBe("invalid")
    expect(read("12 min", hours)).toBe("invalid")
    expect(read("$5", {})).toBe("invalid")
    expect(read("$", usd)).toBe("invalid")
    expect(read("100", { format: "unit", unit: "0" })).toBe(100)
    expect(read("h", hours)).toBe("invalid")
    expect(read("", hours)).toBe("empty")
  })
})
