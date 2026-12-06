import { describe, expect, it } from "vitest"

import { parseNumberInput } from "./number-input"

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

  it("reads commas and dots the way the filter field does", () => {
    expect(value("1,5")).toBe(1.5)
    expect(value("1,2,3")).toBe("invalid")
    expect(value("0.250", "de")).toBe(0.25)
    expect(value("0,250")).toBe(0.25)
  })
})
