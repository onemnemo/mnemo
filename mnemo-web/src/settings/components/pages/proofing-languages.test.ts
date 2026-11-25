/**
 * The rules the spelling page reads the catalogue by. How a language is named is
 * shared with the note's own menu and tested beside it, in the proofing folder.
 *
 * One rule here exists because of something that already went wrong. A scope
 * select that offers a seeded word's bare code beside the dictionary that
 * answers for it lists the same language twice, while one that does not offer it
 * at all leaves that word's row showing no value.
 */

import { describe, expect, it } from "vitest"

import type { ProofingLanguage } from "@/notes/proofing/types"

import { ANY_LANGUAGE, resolveScope, scopeChange, scopeLabel, scopeValues } from "./proofing-languages"

function language(over: Partial<ProofingLanguage> = {}): ProofingLanguage {
  return {
    id: "en-US",
    name: "English",
    region: "United States",
    state: "ready",
    source: "bundled",
    removable: false,
    revision: "1",
    ...over,
  }
}

const CATALOG: ProofingLanguage[] = [
  language(),
  language({ id: "es-ES", name: "Spanish", region: "Spain", state: "loading" }),
]

// Names as the host sent them. How the runtime names a language is language-names' own test.
const named = { name: (entry: ProofingLanguage) => entry.name, region: (entry: ProofingLanguage) => entry.region }

describe("which scope a word sits on", () => {
  it("puts an unscoped word on every language", () => {
    expect(resolveScope(null, CATALOG)).toBe(ANY_LANGUAGE)
  })

  it("keeps a scope that is already a listed id", () => {
    expect(resolveScope("es-ES", CATALOG)).toBe("es-ES")
  })

  // The host decides whether a scoped word applies to a language by primary
  // subtag, so a word seeded as `en` is scoped to the `en-US` on this machine.
  // Showing it any other way puts two options reading "English" in one list.
  it("puts a word seeded with a bare code on the dictionary that answers for it", () => {
    expect(resolveScope("en", CATALOG)).toBe("en-US")
    expect(resolveScope("EN", CATALOG)).toBe("en-US")
  })

  it("leaves a scope no listed language answers for as it is stored", () => {
    expect(resolveScope("de-DE", CATALOG)).toBe("de-DE")
    expect(resolveScope("fr", CATALOG)).toBe("fr")
  })

  // Otherwise a machine carrying both would move an en-US word onto whichever
  // of them the catalogue happened to list first.
  it("prefers the word's own id over another dictionary in the same language", () => {
    const pool = [language({ id: "en-GB", region: "United Kingdom" }), CATALOG[0]]
    expect(resolveScope("en-US", pool)).toBe("en-US")
    expect(resolveScope("en-GB", pool)).toBe("en-GB")
    expect(resolveScope("en", pool)).toBe("en-GB")
  })
})

describe("the scopes a word can be given", () => {
  it("offers every language on the machine and nothing else", () => {
    expect(scopeValues(null, CATALOG)).toEqual([ANY_LANGUAGE, "en-US", "es-ES"])
    expect(scopeValues("es-ES", CATALOG)).toEqual([ANY_LANGUAGE, "en-US", "es-ES"])
  })

  it("does not offer a bare code beside the dictionary that answers for it", () => {
    expect(scopeValues("en", CATALOG)).toEqual([ANY_LANGUAGE, "en-US", "es-ES"])
  })

  // Otherwise the select is handed a value none of its options carry, and the
  // row shows nothing at all.
  it("adds one option for a scope no listed language answers for", () => {
    expect(scopeValues("fr", CATALOG)).toEqual([ANY_LANGUAGE, "en-US", "es-ES", "fr"])
  })

  it("always offers the option the word is sitting on", () => {
    for (const stored of [null, "en", "en-US", "es-ES", "de-DE", "fr"]) {
      expect(scopeValues(stored, CATALOG)).toContain(resolveScope(stored, CATALOG))
    }
  })

  it("never offers the same name twice", () => {
    for (const stored of [null, "en", "en-US", "es-ES", "de-DE", "fr"]) {
      const labels = scopeValues(stored, CATALOG).map((value) =>
        value === ANY_LANGUAGE ? "All languages" : scopeLabel(value, CATALOG, named),
      )
      expect(new Set(labels).size, `duplicate name for a word stored as ${stored}`).toBe(labels.length)
    }
  })

  it("names a stored scope by its catalogue entry", () => {
    expect(scopeLabel("es-ES", CATALOG, named)).toBe("Spanish")
  })

  it("names a bare code by the entry sharing its primary subtag", () => {
    expect(scopeLabel("en", CATALOG, named)).toBe("English")
    expect(scopeLabel("EN", CATALOG, named)).toBe("English")
  })

  it("shows a code the catalogue knows nothing about as it is stored", () => {
    expect(scopeLabel("fr", CATALOG, named)).toBe("fr")
  })
})

describe("changing a word's scope", () => {
  // A removal matches the stored string exactly, so it goes back as it stands
  // rather than as the option the row was showing.
  it("removes at the stored scope and adds at the chosen one", () => {
    expect(scopeChange("en", "es-ES", CATALOG)).toEqual({ from: "en", to: "es-ES" })
    expect(scopeChange("en", ANY_LANGUAGE, CATALOG)).toEqual({ from: "en", to: null })
    expect(scopeChange(null, "en-US", CATALOG)).toEqual({ from: null, to: "en-US" })
  })

  it("does nothing when the pick is the option already shown", () => {
    expect(scopeChange("es-ES", "es-ES", CATALOG)).toBeNull()
    expect(scopeChange(null, ANY_LANGUAGE, CATALOG)).toBeNull()
  })

  // The row for a word seeded as `en` sits on en-US, so picking en-US would
  // rewrite the stored string without changing anything the user can see.
  it("does nothing when a seeded word is set to the dictionary it already uses", () => {
    expect(scopeChange("en", "en-US", CATALOG)).toBeNull()
  })
})
