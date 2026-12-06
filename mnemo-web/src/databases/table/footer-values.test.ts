import { describe, expect, it } from "vitest"

import { formatCalcValue, shownCalcValue } from "./footer-values"

describe("formatCalcValue", () => {
  it("writes counts as whole numbers in the locale", () => {
    expect(formatCalcValue("count_all", 1854, { id: "n", type: "number" }, "en")).toBe("1,854")
    expect(formatCalcValue("count_all", 1854, { id: "n", type: "number" }, "de")).toBe("1.854")
  })

  it("writes the percent calculations as percentages", () => {
    expect(formatCalcValue("percent_empty", 0.25, { id: "t", type: "text" }, "en")).toBe("25%")
    expect(formatCalcValue("percent_checked", 2 / 3, { id: "c", type: "check" }, "en")).toBe("66.7%")
  })

  it("writes a number calculation the way the property writes its numbers", () => {
    expect(formatCalcValue("sum", 1854.5, { id: "n", type: "number", config: { decimals: 1, format: "separators" } }, "en")).toBe("1,854.5")
    expect(formatCalcValue("average", 4.5, { id: "n", type: "number", config: { decimals: 2 } }, "en")).toBe("4.50")
  })
})

describe("formatCalcValue rounding", () => {
  const plain = { id: "n", type: "number" } as const

  it("drops the digits binary arithmetic leaves behind", () => {
    expect(formatCalcValue("average", 421.000000000002, plain, "en")).toBe("421")
    expect(formatCalcValue("sum", 0.1 + 0.2, plain, "en")).toBe("0.3")
    expect(formatCalcValue("median", 0.1 + 0.2, plain, "en")).toBe("0.3")
    expect(formatCalcValue("range", 43.6 - 0.1, plain, "en")).toBe("43.5")
  })

  it("rounds an average to two decimals, and to three digits below 1", () => {
    expect(formatCalcValue("average", 140.333333333333, plain, "en")).toBe("140.33")
    expect(formatCalcValue("average", -58.456, plain, "en")).toBe("-58.46")
    expect(formatCalcValue("average", 0.000123456, plain, "en")).toBe("0.000123")
  })

  it("keeps the decimals of a value that is one of the stored numbers", () => {
    expect(formatCalcValue("max", 1.2345, plain, "en")).toBe("1.2345")
    expect(formatCalcValue("median", 1.2345, plain, "en")).toBe("1.2345")
    expect(formatCalcValue("sum", 1234567.125, plain, "en")).toBe("1234567.125")
  })

  it("does not cut into a long or a tiny number", () => {
    expect(formatCalcValue("max", 1733788812345, plain, "en")).toBe("1733788812345")
    expect(formatCalcValue("sum", 9007199254740991, plain, "en")).toBe("9007199254740991")
    expect(formatCalcValue("sum", 1733788812345.5, plain, "en")).toBe("1733788812345.5")
    expect(formatCalcValue("min", 3e-11, { id: "n", type: "number", config: { format: "separators" } }, "en")).toBe("0.00000000003")
    expect(formatCalcValue("sum", 3e-11, { id: "n", type: "number", config: { format: "separators" } }, "en")).toBe("0.00000000003")
  })

  it("rounds a negative average the way it rounds a positive one", () => {
    expect(formatCalcValue("average", 1.125, plain, "en")).toBe("1.13")
    expect(formatCalcValue("average", -1.125, plain, "en")).toBe("-1.13")
  })

  it("rounds under a format that sets no decimals", () => {
    expect(formatCalcValue("average", 4210.000000000002, { id: "n", type: "number", config: { format: "separators" } }, "en")).toBe("4,210")
    expect(formatCalcValue("average", 33.333333333, { id: "n", type: "number", config: { format: "percent" } }, "en")).toBe("33.33%")
  })

  it("leaves set decimals to the property", () => {
    expect(formatCalcValue("average", 1.23456, { id: "n", type: "number", config: { decimals: 4 } }, "en")).toBe("1.2346")
  })
})

describe("shownCalcValue", () => {
  it("shows a sum over nothing as 0 and leaves other empty answers empty", () => {
    expect(shownCalcValue("sum", null)).toBe(0)
    expect(shownCalcValue("average", null)).toBeNull()
    expect(shownCalcValue("sum", 12)).toBe(12)
  })
})
