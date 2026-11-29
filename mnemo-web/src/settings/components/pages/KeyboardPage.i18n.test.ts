import { describe, expect, it } from "vitest"

import { mergedEnglishBundle, readRepoText, resolves } from "@/i18n/test-bundle"

const PAGE_SOURCE = readRepoText("mnemo-web", "src", "settings", "components", "pages", "KeyboardPage.tsx")
const CORE_MODULE = readRepoText("Mnemo.Infrastructure", "Modules", "Core", "CoreBackendModule.cs")
const NOTES_MODULE = readRepoText("Mnemo.Infrastructure", "Modules", "Notes", "NotesBackendModule.cs")
const MINDMAP_MODULE = readRepoText("Mnemo.Infrastructure", "Modules", "Mindmap", "MindmapBackendModule.cs")
const FLASHCARDS_MODULE = readRepoText("Mnemo.Infrastructure", "Modules", "Flashcards", "FlashcardsBackendModule.cs")

interface ActionLabel {
  actionId: string
  labelKey: string
  categoryKey: string
}

function parseExplicitDefinitions(source: string): ActionLabel[] {
  const starts = [...source.matchAll(/ActionId\s*=\s*"([^"]+)"/g)]
  const results: ActionLabel[] = []

  starts.forEach((match, index) => {
    const from = match.index ?? 0
    const to = starts[index + 1]?.index ?? from + 800
    const slice = source.slice(from, to)
    const labelKey = slice.match(/DisplayLabelKey\s*=\s*"([^"]+)"/)?.[1]
    const categoryKey = slice.match(/DisplayCategoryKey\s*=\s*"([^"]+)"/)?.[1]
    if (labelKey && categoryKey) results.push({ actionId: match[1], labelKey, categoryKey })
  })

  return results
}

function parseEditorChords(source: string): ActionLabel[] {
  const array = source.match(/Chords\s*=\s*\[([\s\S]*?)\];/)?.[1] ?? ""
  const entries = array.matchAll(/new\("([^"]+)",\s*"[^"]+",\s*(?:null|"[^"]+")(?:,\s*"([^"]+)")?\)/g)
  return [...entries].map((entry) => ({
    actionId: entry[1],
    labelKey: entry[1],
    categoryKey: entry[2] ?? "category.formatting",
  }))
}

function parseMindmapChords(source: string): ActionLabel[] {
  const array = source.match(/Definitions\s*=\s*\[([\s\S]*?)\];/)?.[1] ?? ""
  const ids = [...array.matchAll(/Chords\("([^"]+)"/g)].map((entry) => entry[1])
  return ids.map((actionId) => ({ actionId, labelKey: actionId, categoryKey: "category.mindmap" }))
}

function parseFlashcardsChords(source: string): ActionLabel[] {
  const namespaces = new Map(
    [...source.matchAll(/const string (\w+)\s*=\s*"([^"]+)"/g)].map((entry) => [entry[1], entry[2]] as const),
  )
  const array = source.match(/Definitions\s*=\s*\[([\s\S]*?)\];/)?.[1] ?? ""
  const entries = [...array.matchAll(/Chords\((\w+),\s*"([^"]+)"/g)]
  return entries.map((entry) => ({
    actionId: entry[2],
    labelKey: entry[2],
    categoryKey: `category.${namespaces.get(entry[1]) ?? entry[1]}`,
  }))
}

function allKeybindActions(): ActionLabel[] {
  return [
    ...parseExplicitDefinitions(CORE_MODULE),
    ...parseEditorChords(CORE_MODULE),
    ...parseExplicitDefinitions(NOTES_MODULE),
    ...parseMindmapChords(MINDMAP_MODULE),
    ...parseFlashcardsChords(FLASHCARDS_MODULE),
  ]
}

const CHROME_KEYS = [
  "keybindManager.searchPlaceholder",
  "keybindManager.resetAll",
  "keybindManager.editShortcut",
  "keybindManager.editorScopeLocked",
  "keybindManager.editorPressShortcut",
  "keybindManager.editorRestoreDefault",
] as const

describe("KeyboardPage translations", () => {
  const bundle = mergedEnglishBundle()
  const actions = allKeybindActions()

  it("finds a non-trivial number of actions to check", () => {
    expect(actions.length).toBeGreaterThan(50)
  })

  it("still resolves its own chrome strings under Keybinds", () => {
    expect(PAGE_SOURCE).toMatch(/const NS = "Keybinds"/)
    for (const key of CHROME_KEYS) {
      expect(resolves(bundle, "Keybinds", key), `Keybinds/${key} is missing from the merged bundle`).toBe(true)
    }
  })

  it.each(allKeybindActions())("gives $actionId a real label and category", ({ actionId, labelKey, categoryKey }) => {
    expect(resolves(bundle, "Keybinds", labelKey), `Keybinds/${labelKey} (label for ${actionId}) is missing`).toBe(
      true,
    )
    expect(
      resolves(bundle, "Keybinds", categoryKey),
      `Keybinds/${categoryKey} (category for ${actionId}) is missing`,
    ).toBe(true)
  })
})
