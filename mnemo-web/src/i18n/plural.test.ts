import { afterEach, describe, expect, it } from "vitest"

import { formatCount, pluralKey, pluralKeyFor, tPlural } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import type { TranslateFn } from "@/i18n/types"

const KEYS = { one: "CardsAddedOne", many: "CardsAddedMany" }

const t: TranslateFn = (ns, key, params) =>
  `${ns}.${key}(${Object.entries(params ?? {})
    .map(([name, value]) => `${name}=${value}`)
    .join(",")})`

describe("pluralKey", () => {
  afterEach(() => useI18nStore.setState({ language: "en" }))

  it.each(["en", "de", "es", "nb"])("reads the one key only for a single item in %s", (locale) => {
    expect(pluralKey(KEYS, 1, locale)).toBe(KEYS.one)
    expect(pluralKey(KEYS, 0, locale)).toBe(KEYS.many)
    expect(pluralKey(KEYS, 2, locale)).toBe(KEYS.many)
    expect(pluralKey(KEYS, 21, locale)).toBe(KEYS.many)
  })

  it("always reads the many key in Japanese, which has one form", () => {
    expect(pluralKey(KEYS, 1, "ja")).toBe(KEYS.many)
    expect(pluralKey(KEYS, 5, "ja")).toBe(KEYS.many)
  })

  it("follows the active language when no locale is given", () => {
    useI18nStore.setState({ language: "ja" })
    expect(pluralKey(KEYS, 1)).toBe(KEYS.many)
    useI18nStore.setState({ language: "nb" })
    expect(pluralKey(KEYS, 1)).toBe(KEYS.one)
  })

  it("falls back to English rules for a tag Intl cannot read", () => {
    expect(pluralKey(KEYS, 1, "not a locale")).toBe(KEYS.one)
  })
})

describe("tPlural", () => {
  it("fills in the count beside the other params", () => {
    expect(tPlural(t, "TransferWarnings", KEYS, 12, { deckName: "Spanish" }, "en")).toBe(
      "TransferWarnings.CardsAddedMany(deckName=Spanish,count=12)",
    )
    expect(tPlural(t, "TransferWarnings", KEYS, 1, undefined, "en")).toBe("TransferWarnings.CardsAddedOne(count=1)")
  })

  it("lets the count win over a param of the same name", () => {
    expect(tPlural(t, "TransferWarnings", KEYS, 3, { count: 99 }, "en")).toBe("TransferWarnings.CardsAddedMany(count=3)")
  })

  it("writes the count the way the language groups its digits", () => {
    expect(tPlural(t, "TransferWarnings", KEYS, 12345, undefined, "de")).toBe(
      `TransferWarnings.CardsAddedMany(count=${formatCount(12345, "de")})`,
    )
  })
})

describe("suffixed plural keys", () => {
  const bundle = {
    Ns: {
      Files_one: "{count} file",
      Files_few: "{count} files (few)",
      Files_many: "{count} files (many)",
      Files_other: "{count} files",
      Only_other: "{count} things",
      Plain: "things",
    },
  }
  const translate = createTranslate(bundle)
  const inNs = (key: string) => translate("Ns", key)

  it("reads the key for the language's category", () => {
    expect(pluralKeyFor(inNs, "Files", 1, "pl")).toBe("Files_one")
    expect(pluralKeyFor(inNs, "Files", 3, "pl")).toBe("Files_few")
    expect(pluralKeyFor(inNs, "Files", 5, "pl")).toBe("Files_many")
    expect(pluralKeyFor(inNs, "Files", 1.5, "pl")).toBe("Files_other")
  })

  it("falls back to the other form when the category has no key", () => {
    expect(pluralKeyFor(inNs, "Only", 1, "en")).toBe("Only_other")
    expect(pluralKeyFor(inNs, "Files", 5, "en")).toBe("Files_other")
  })

  it("falls back to the plain key when no suffixed key exists", () => {
    expect(pluralKeyFor(inNs, "Plain", 4, "en")).toBe("Plain")
  })

  it("reads the other form for every count in Japanese", () => {
    expect(pluralKeyFor(inNs, "Files", 1, "ja")).toBe("Files_other")
  })

  it("fills in the count", () => {
    expect(tPlural(translate, "Ns", "Files", 1, undefined, "en")).toBe("1 file")
    expect(tPlural(translate, "Ns", "Files", 2, undefined, "en")).toBe("2 files")
    expect(tPlural(translate, "Ns", "Files", 3, undefined, "pl")).toBe("3 files (few)")
  })
})

describe("formatCount", () => {
  afterEach(() => useI18nStore.setState({ language: "en" }))

  it("groups digits for the language it is given", () => {
    expect(formatCount(12345, "en")).toBe("12,345")
    expect(formatCount(12345, "de")).toBe("12.345")
  })

  it("follows the active language rather than the browser's when no locale is given", () => {
    useI18nStore.setState({ language: "de" })
    expect(formatCount(12345)).toBe("12.345")
  })

  it("falls back to English grouping for a tag Intl cannot read", () => {
    expect(formatCount(12345, "not a locale")).toBe("12,345")
  })
})
