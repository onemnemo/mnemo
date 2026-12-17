import { describe, expect, it } from "vitest"

import { mergedEnglishBundle, resolves } from "@/i18n/test-bundle"

const IMAGE_EDITOR_KEYS = [
  "ImageEditorTitle",
  "ImageEditorChoose",
  "ImageEditorDropHint",
  "ImageEditorDropToAdd",
  "ImageEditorDropToUse",
  "ImageEditorReading",
  "ImageEditorReset",
  "ImageEditorAspect",
  "ImageEditorAspectOriginal",
  "ImageEditorAspectSquare",
  "ImageEditorAspect43",
  "ImageEditorAspect169",
  "ImageEditorAspect32",
  "ImageEditorAspectFree",
  "ImageEditorStageLabel",
  "ImageEditorTooLarge",
  "ImageEditorUnsupported",
  "ImageEditorLoadFailed",
] as const

const COMMON_KEYS = ["Close", "Cancel", "Save"] as const

describe("image editor translations", () => {
  const bundle = mergedEnglishBundle()

  it.each(IMAGE_EDITOR_KEYS)("resolves NotesEditor/%s", (key) => {
    expect(resolves(bundle, "NotesEditor", key), `NotesEditor/${key} is missing`).toBe(true)
  })

  it.each(COMMON_KEYS)("resolves Common/%s", (key) => {
    expect(resolves(bundle, "Common", key), `Common/${key} is missing`).toBe(true)
  })
})
