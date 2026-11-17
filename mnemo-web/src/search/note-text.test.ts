import { describe, expect, it } from "vitest"

import { noteLines, PREVIEW_LINES } from "./note-text"

const paragraph = (text: string, children?: unknown[]) => ({
  id: text,
  type: "Paragraph",
  spans: [{ kind: "text", text }],
  children: children ?? null,
})

describe("noteLines", () => {
  it("reads one line per block, children after their parent, and skips empty blocks", () => {
    const blocks = [paragraph("First"), paragraph(""), paragraph("Second", [paragraph("Nested")])]
    expect(noteLines(blocks)).toEqual(["First", "Second", "Nested"])
  })

  it("stops after the lines the preview can show", () => {
    const blocks = Array.from({ length: 40 }, (_, i) => paragraph(`Line ${i}`))
    expect(noteLines(blocks)).toHaveLength(PREVIEW_LINES)
  })

  it("returns nothing for a note without blocks", () => {
    expect(noteLines(null)).toEqual([])
    expect(noteLines([])).toEqual([])
  })
})
