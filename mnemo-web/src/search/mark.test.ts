import { describe, expect, it } from "vitest"

import { fuzzy } from "./commands"
import { segmentsAt, segmentsOf } from "./mark"

describe("segmentsOf", () => {
  it("marks every occurrence of every word, keeping the original casing", () => {
    expect(segmentsOf("The Krebs cycle and the cycle", ["cycle", "krebs"])).toEqual([
      { text: "The ", hit: false },
      { text: "Krebs", hit: true },
      { text: " ", hit: false },
      { text: "cycle", hit: true },
      { text: " and the ", hit: false },
      { text: "cycle", hit: true },
    ])
  })

  it("returns the text whole when there is nothing to mark", () => {
    expect(segmentsOf("Anatomy", [])).toEqual([{ text: "Anatomy", hit: false }])
    expect(segmentsOf("Anatomy", ["zzz"])).toEqual([{ text: "Anatomy", hit: false }])
  })

  it("treats punctuation in a word as text, not a pattern", () => {
    expect(segmentsOf("axb a.b", ["a.b"])).toEqual([
      { text: "axb ", hit: false },
      { text: "a.b", hit: true },
    ])
    expect(() => segmentsOf("f(x)", ["("])).not.toThrow()
  })
})

describe("segmentsAt", () => {
  it("marks the letters fuzzy found, with an emoji before them", () => {
    const text = "📘 Study cards"
    const match = fuzzy(text, "study")!
    expect(segmentsAt(text, match.idx).filter((s) => s.hit).map((s) => s.text).join("")).toBe("Study")
  })

  it("returns the text whole when nothing matched", () => {
    expect(segmentsAt("Theme", [])).toEqual([{ text: "Theme", hit: false }])
  })
})
