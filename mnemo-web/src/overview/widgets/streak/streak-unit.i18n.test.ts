import { describe, expect, it } from "vitest"

import { tPlural } from "@/i18n/plural"
import { readRepoText, type Bundle } from "@/i18n/test-bundle"
import { createTranslate } from "@/i18n/translate"

describe("the unit beside the streak", () => {
  it.each([
    ["en", "day", "days"],
    ["de", "Tag", "Tage"],
    ["es", "día", "días"],
    ["fr", "jour", "jours"],
    ["ja", "日", "日"],
    ["nb", "dag", "dager"],
  ])("agrees with the count in %s", (locale, one, many) => {
    const t = createTranslate(JSON.parse(readRepoText("Mnemo.Infrastructure", "Languages", `${locale}.json`)) as Bundle)
    expect(tPlural(t, "WidgetStreak", "Days", 1, {}, locale)).toBe(one)
    expect(tPlural(t, "WidgetStreak", "Days", 12, {}, locale)).toBe(many)
  })
})
