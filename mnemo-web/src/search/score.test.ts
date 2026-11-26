import { describe, expect, it } from "vitest"

import { foldHit, scopeFor, score } from "./score"
import type { Hit } from "./types"

function hit(partial: Partial<Hit> & Pick<Hit, "id" | "kind" | "title">): Hit {
  return { entityId: partial.id, ...partial }
}

const NOTES = [
  hit({ id: "n1", kind: "note", title: "The Krebs Cycle" }),
  hit({ id: "n2", kind: "note", title: "Bicycles" }),
  hit({ id: "n3", kind: "note", title: "Cycle" }),
]

describe("score", () => {
  it("ranks exact, prefix, word-start and mid-word matches in that order", () => {
    const ranked = [...NOTES].sort((a, b) => score(b, "cycle") - score(a, "cycle"))
    expect(ranked.map((h) => h.title)).toEqual(["Cycle", "The Krebs Cycle", "Bicycles"])
  })

  it("scores context and hidden keywords below any title match", () => {
    const byTitle = score(hit({ id: "a", kind: "note", title: "Anatomy" }), "anat")
    const byContext = score(hit({ id: "b", kind: "note", title: "Zebra", context: "Anatomy" }), "anat")
    const byKeyword = score(hit({ id: "c", kind: "note", title: "Zebra", keywords: "anatomy" }), "anat")

    expect(byTitle).toBeGreaterThan(byContext)
    expect(byContext).toBeGreaterThan(byKeyword)
    expect(byKeyword).toBeGreaterThan(0)
  })

  it("scores a folded hit exactly as it scores the plain one", () => {
    const hits = [
      ...NOTES,
      hit({ id: "n4", kind: "note", title: "Zebra", context: "Anatomy Notes", keywords: "Striped HORSE" }),
      hit({ id: "n5", kind: "deck", title: "İstanbul" }),
      hit({ id: "n6", kind: "note", title: "" }),
    ]
    for (const needle of ["cycle", "anat", "horse", "stan", "krebs cycle", "zzz", "e"]) {
      for (const plain of hits) expect(score(foldHit(plain), needle)).toBe(score(plain, needle))
    }
  })

  it("keeps the original fields when folding", () => {
    const folded = foldHit(hit({ id: "n4", kind: "note", title: "Zebra", context: "Anatomy" }))
    expect(folded.folded).toEqual({ title: "zebra", context: "anatomy", keywords: "" })
    expect(folded.title).toBe("Zebra")
  })

  it("returns zero when nothing matches", () => {
    expect(score(hit({ id: "a", kind: "note", title: "Anatomy" }), "zzz")).toBe(0)
  })

  it("does not treat query punctuation as a pattern", () => {
    // Regex metacharacters reach the word-start test; unescaped, "a.b" would match
    // "axb" and, worse, "(" would throw.
    expect(() => score(hit({ id: "a", kind: "note", title: "Notes (draft)" }), "(")).not.toThrow()
    expect(score(hit({ id: "a", kind: "note", title: "axb" }), "a.b")).toBe(0)
  })
})

describe("scopeFor", () => {
  it("maps the tag prefix and nothing else", () => {
    expect(scopeFor("#")).toBe("tags")
    expect(scopeFor(">")).toBeNull()
    expect(scopeFor("a")).toBeNull()
    expect(scopeFor("")).toBeNull()
  })
})
