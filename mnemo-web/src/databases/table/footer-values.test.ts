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
    expect(formatCalcValue("sum", 1854.5, { id: "n", type: "number", config: { decimals: 1, format: "commas" } }, "en")).toBe("1,854.5")
    expect(formatCalcValue("average", 4.5, { id: "n", type: "number", config: { decimals: 2 } }, "en")).toBe("4.50")
  })
})

describe("shownCalcValue", () => {
  it("shows a sum over nothing as 0 and leaves other empty answers empty", () => {
    expect(shownCalcValue("sum", null)).toBe(0)
    expect(shownCalcValue("average", null)).toBeNull()
    expect(shownCalcValue("sum", 12)).toBe(12)
  })
})
