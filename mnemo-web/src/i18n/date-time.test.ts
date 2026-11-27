import { describe, expect, it } from "vitest"

import { formatDateTime } from "./date-time"

describe("formatDateTime", () => {
  const at = new Date(2026, 2, 4, 15, 5)

  it("shows the date and the time in the locale", () => {
    expect(formatDateTime("en-US", at)).toBe(new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(at))
    expect(formatDateTime("en-US", at)).toContain("2026")
  })

  it("takes an ISO string or a timestamp", () => {
    expect(formatDateTime("en-US", at.toISOString())).toBe(formatDateTime("en-US", at))
    expect(formatDateTime("en-US", at.getTime())).toBe(formatDateTime("en-US", at))
  })

  it("follows the locale it is given", () => {
    expect(formatDateTime("de-DE", at)).not.toBe(formatDateTime("en-US", at))
  })
})
