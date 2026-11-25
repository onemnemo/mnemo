import { describe, expect, it } from "vitest"

import { createLanguageNamer } from "@/notes/proofing/language-names"
import type { ProofingLanguage } from "@/notes/proofing/types"

import { dictionaryPair, filterRows, foldForSearch, languageRows, toggled } from "./language-list"

function language(id: string, name: string, region = ""): ProofingLanguage {
  return {
    id,
    name,
    region,
    state: "ready",
    source: "bundled",
    removable: false,
    revision: "1",
  }
}

const EN_US = language("en-US", "English", "United States")
const EN_GB = language("en-GB", "English", "United Kingdom")
const ES = language("es-ES", "Spanish", "Spain")
const DE = language("de-DE", "German", "Germany")
const namer = createLanguageNamer("en")

describe("the language rows", () => {
  it("puts the pinned languages first, then the rest by name", () => {
    const rows = languageRows([EN_US, ES, DE, EN_GB], ["es-ES"], ["es-ES"], namer)
    expect(rows.map((row) => row.language.id)).toEqual(["es-ES", "en-GB", "en-US", "de-DE"])
  })

  it("keeps the pinned order whatever is ticked now", () => {
    const rows = languageRows([EN_US, ES, DE], ["es-ES", "en-US"], ["de-DE"], namer)
    expect(rows.map((row) => row.language.id)).toEqual(["es-ES", "en-US", "de-DE"])
    expect(rows.map((row) => row.ticked)).toEqual([false, false, true])
  })

  it("adds the region where two entries share a name", () => {
    const rows = languageRows([EN_US, EN_GB], [], [], namer)
    expect(rows.map((row) => row.label)).toEqual(["English (United Kingdom)", "English (United States)"])
  })
})

describe("searching", () => {
  const rows = languageRows([EN_US, ES, DE], [], [], createLanguageNamer("es"))

  it("ignores case", () => {
    expect(filterRows(rows, "ALEM").map((row) => row.language.id)).toEqual(["de-DE"])
  })

  it("ignores accents on either side", () => {
    expect(foldForSearch("Español")).toBe("espanol")
    expect(filterRows(rows, "espanol").map((row) => row.language.id)).toEqual(["es-ES"])
  })

  it("returns everything for an empty query", () => {
    expect(filterRows(rows, "  ")).toHaveLength(3)
  })

  it("returns nothing when no name matches", () => {
    expect(filterRows(rows, "klingon")).toEqual([])
  })
})

describe("ticking", () => {
  it("adds at the end", () => {
    expect(toggled(["en-US"], "es-ES")).toEqual(["en-US", "es-ES"])
  })

  it("removes, down to an empty list", () => {
    expect(toggled(["en-US"], "en-US")).toEqual([])
  })
})

describe("the picked files", () => {
  const file = (name: string) => new File(["x"], name)

  it("finds the pair in either order", () => {
    const pair = dictionaryPair([file("nb_NO.dic"), file("nb_NO.AFF")])
    expect(pair?.aff.name).toBe("nb_NO.AFF")
    expect(pair?.dic.name).toBe("nb_NO.dic")
  })

  it.each([
    [["a.dic"]],
    [["a.aff", "a.txt"]],
    [["a.aff", "b.aff"]],
    [["a.aff", "a.dic", "a.txt"]],
    [[]],
  ])("refuses %j", (names) => {
    expect(dictionaryPair(names.map(file))).toBeNull()
  })
})
