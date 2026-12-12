import { describe, expect, it } from "vitest"

import { mergedEnglishBundle, resolves } from "@/i18n/test-bundle"

const PEEK_KEYS = [
  "PeekLabel",
  "PeekOpenInSidePeek",
  "PeekResize",
  "PeekFold",
  "PeekDock",
  "PeekFloat",
  "PeekOpenFull",
  "PeekPrevious",
  "PeekNext",
  "PeekExpand",
  "PeekDeckCards",
  "PeekTooLongTitle",
  "PeekTooLongDescription",
  "PeekMapView",
  "PeekViewMap",
  "PeekViewOutline",
  "PeekTopics_one",
  "PeekTopics_other",
  "PeekOutlineEmpty",
  "PeekMapFailedTitle",
  "PeekMapFailedDescription",
] as const

const BORROWED = [
  ["Notes", "Untitled"],
  ["Notes", "LoadFailedTitle"],
  ["Notes", "LoadFailedDescription"],
  ["Notes", "QuarantineTitle"],
  ["Notes", "QuarantineDescription"],
  ["Notes", "Retry"],
  ["Flashcards", "PeekCard"],
  ["Flashcards", "ColLapses"],
  ["Flashcards", "FieldFront"],
  ["Flashcards", "FieldBack"],
  ["Common", "Close"],
  ["Notes", "Retry"],
  ["Mindmap", "UntitledMap"],
  ["Mindmap", "ZoomIn"],
  ["Mindmap", "ZoomOut"],
  ["Mindmap", "FitToScreenTooltip"],
] as const

describe("side peek translations", () => {
  const bundle = mergedEnglishBundle()

  it.each(PEEK_KEYS)("resolves App/%s", (key) => {
    expect(resolves(bundle, "App", key), `App/${key} is missing from the merged bundle`).toBe(true)
  })

  it("carries no App/Peek key the panel cannot reach", () => {
    const written = Object.keys(bundle.App ?? {}).filter((key) => key.startsWith("Peek"))
    expect(written.filter((key) => !PEEK_KEYS.includes(key as (typeof PEEK_KEYS)[number]))).toEqual([])
  })

  it.each(BORROWED)("resolves %s/%s, which the renderers read", (namespace, key) => {
    expect(resolves(bundle, namespace, key), `${namespace}/${key} is missing`).toBe(true)
  })
})
