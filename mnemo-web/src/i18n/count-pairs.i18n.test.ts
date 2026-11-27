import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { pluralKey, tPlural } from "./plural"
import { findModuleEnglishBundles, repoFile, type Bundle } from "./test-bundle"
import { createTranslate } from "./translate"

const LANGUAGES = ["en", "de", "es", "ja", "nb"] as const

function mergedBundle(language: string): Bundle {
  const files = [
    repoFile("Mnemo.Infrastructure", "Languages", `${language}.json`),
    ...findModuleEnglishBundles().map((file) => file.replace(/en\.json$/, `${language}.json`)),
  ]
  const merged: Bundle = {}
  for (const file of files) {
    for (const [ns, entries] of Object.entries(JSON.parse(readFileSync(file, "utf8")) as Bundle)) {
      merged[ns] ??= {}
      Object.assign(merged[ns], entries)
    }
  }
  return merged
}

/** Count strings outside flashcards that read the count's form from the language's rules. */
const PAIRS = [
  ["WidgetActivity", "ReviewsTotal"],
  ["WidgetActivity", "ReviewsOnDay"],
  ["WidgetStreak", "ReviewsOnDay"],
  ["WidgetDeck", "CaughtUp"],
  ["Settings", "HiddenSettings"],
  ["Settings", "KeyboardConflicts"],
  ["Common", "MinutesAgo"],
  ["Common", "HoursAgo"],
  ["Common", "DaysAgo"],
  ["Common", "WeeksAgo"],
  ["Common", "MonthsAgo"],
  ["Common", "YearsAgo"],
] as const

/** Count strings written as `Base_one` and `Base_other`, picked by the language's plural rules. */
const SUFFIXED = [
  ["Notes", "WordCount"],
  ["Notes", "OverviewCount"],
  ["Notes", "OverviewFolderCount"],
  ["Notes", "PdfPageCount"],
  ["NotesEditor", "BlockCount"],
  ["Settings", "ProofingPersonalCount"],
  ["Settings", "SearchResultsSubtitle"],
  ["TransferWarnings", "ProofingWordsSkipped"],
  ["Trash", "EmptyDone"],
  ["Trash", "EmptyBlocked"],
  ["Trash", "Contained"],
  ["Trash", "KeptForDays"],
  ["Trash", "TipTitle"],
  ["Trash", "Selected"],
  ["Trash", "PurgeBlocked"],
  ["Trash", "DeleteSelectedConfirm"],
  ["Trash", "BulkRestored"],
  ["Trash", "BulkRestoredSome"],
  ["Trash", "EmptyKeep"],
  ["Library", "Pages"],
  ["Library", "Decks"],
  ["Library", "Maps"],
  ["App", "PeekTopics"],
  ["Flashcards", "BetweenDecksDone"],
  ["Flashcards", "BetweenCardsLeft"],
  ["Flashcards", "BetweenDueTomorrow"],
  ["Flashcards", "CaughtUpTomorrow"],
  ["Flashcards", "CaughtUpWeek"],
  ["Flashcards", "FactSavesAs"],
  ["Flashcards", "CardEditorAdded"],
  ["Flashcards", "CardTypesUnlistedCards"],
  ["Flashcards", "StudyOcclusionImage"],
  ["Flashcards", "TileSummaryDue"],
  ["Flashcards", "TileSummaryNew"],
] as const

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()

describe("count strings outside flashcards", () => {
  it.each(LANGUAGES)("fills both halves of every pair in %s, reading the count in each", (language) => {
    const bundle = mergedBundle(language)
    for (const [ns, base] of PAIRS) {
      const one = bundle[ns]?.[`${base}One`]
      const many = bundle[ns]?.[`${base}Many`]
      expect(one, `${language} ${ns}.${base}One`).toBeTypeOf("string")
      expect(many, `${language} ${ns}.${base}Many`).toBeTypeOf("string")
      expect(placeholders(one!), `${language} ${ns}.${base}`).toEqual(placeholders(many!))
      expect(placeholders(one!), `${language} ${ns}.${base}`).toContain("count")
    }
  })

  it.each(LANGUAGES)("fills the forms %s needs for every suffixed count string", (language) => {
    const bundle = mergedBundle(language)
    for (const [ns, base] of SUFFIXED) {
      const other = bundle[ns]?.[`${base}_other`]
      expect(other, `${language} ${ns}.${base}_other`).toBeTypeOf("string")
      expect(placeholders(other!).length, `${language} ${ns}.${base}`).toBeGreaterThan(0)
      if (language === "ja") {
        expect(bundle[ns]?.[`${base}_one`], `ja ${ns}.${base}_one`).toBeUndefined()
        continue
      }
      const one = bundle[ns]?.[`${base}_one`]
      expect(one, `${language} ${ns}.${base}_one`).toBeTypeOf("string")
    }
  })

  it.each(LANGUAGES)("leaves no One or Many spelling of a suffixed count string in %s", (language) => {
    const bundle = mergedBundle(language)
    for (const [ns, base] of SUFFIXED) {
      expect(bundle[ns]?.[`${base}One`], `${language} ${ns}.${base}One`).toBeUndefined()
      expect(bundle[ns]?.[`${base}Many`], `${language} ${ns}.${base}Many`).toBeUndefined()
    }
  })

  it("reads a count of one in the singular in English", () => {
    const t = createTranslate(mergedBundle("en"))
    const one = (ns: string, base: string, params?: Record<string, string | number>) =>
      tPlural(t, ns, { one: `${base}One`, many: `${base}Many` }, 1, params, "en")

    expect(one("WidgetActivity", "ReviewsTotal")).toBe("1 review")
    expect(one("WidgetStreak", "ReviewsOnDay", { 1: "May 3" })).toBe("1 review on May 3")
    expect(one("WidgetDeck", "CaughtUp")).toBe("Caught up, 1 card")
    expect(one("Settings", "HiddenSettings")).toBe("1 setting is hidden.")
    expect(pluralKey({ one: "ReviewsTotalOne", many: "ReviewsTotalMany" }, 0, "en")).toBe("ReviewsTotalMany")
  })

  it.each(LANGUAGES)("leaves no copy of the old word count key in %s", (language) => {
    expect(mergedBundle(language).Notes?.WordCountFormat).toBeUndefined()
    const shared = JSON.parse(
      readFileSync(repoFile("Mnemo.Infrastructure", "Languages", `${language}.json`), "utf8"),
    ) as Bundle
    expect(shared.Notes?.WordCountFormat).toBeUndefined()
  })

  it("reads a trash count of one in the singular in English", () => {
    const t = createTranslate(mergedBundle("en"))
    expect(tPlural(t, "Trash", "Contained", 1, undefined, "en")).toBe("1 item inside")
    expect(tPlural(t, "Trash", "KeptForDays", 1, undefined, "en")).toBe("Kept for 1 day, then deleted for good.")
    expect(tPlural(t, "Trash", "EmptyDone", 1, undefined, "en")).toBe("Deleted 1 item for good")
    expect(tPlural(t, "Trash", "PurgeBlocked", 1, undefined, "en")).toBe(
      "1 other item in the trash belongs to this one. Restore or delete it first.",
    )
    expect(tPlural(createTranslate(mergedBundle("en")), "Notes", "WordCount", 1, undefined, "en")).toBe("1 word")
    expect(tPlural(createTranslate(mergedBundle("ja")), "Trash", "Contained", 1, undefined, "ja")).toBe("1 件が中にあります")
  })
})
