import { describe, expect, it } from "vitest"

import { formatDateCell, formatNumberCell } from "./format"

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

  it("writes the medium date and a range", () => {
    expect(formatDateCell({ start: "2026-12-24", end: "2026-12-26" }, "en")).toBe("Dec 24, 2026 \u2192 Dec 26, 2026")
  })
})
