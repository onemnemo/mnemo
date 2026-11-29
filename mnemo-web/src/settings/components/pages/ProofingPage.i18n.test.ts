import { describe, expect, it } from "vitest"

import { mergedEnglishBundle, readRepoText, resolves } from "@/i18n/test-bundle"

const PAGES = ["ProofingPage.tsx", "ProofingLanguagesDialog.tsx", "ProofingWordsDialog.tsx"]

const SOURCES = PAGES.map((file) => ({
  file,
  text: readRepoText("mnemo-web", "src", "settings", "components", "pages", file),
}))

const SCHEMA = readRepoText("mnemo-web", "src", "settings", "schema.ts")

function keysIn(source: string): string[] {
  return [...source.matchAll(/\bst\("([A-Za-z0-9_.]+)"/g)].map((match) => match[1])
}

// Normalised to LF first because the checkout is CRLF and a double LF terminator would match nothing.
function schemaKeys(source: string): string[] {
  const category = /\{\s*id: "Proofing",[\s\S]*?\},\s*\n\n/.exec(source.replace(/\r\n/g, "\n"))?.[0] ?? ""
  return [...category.matchAll(/title: "([A-Za-z0-9_.]+)"/g)].map((match) => match[1])
}

const KEYS = [...new Set([...SOURCES.flatMap((source) => keysIn(source.text)), ...schemaKeys(SCHEMA)])]

describe("Proofing settings translations", () => {
  const bundle = mergedEnglishBundle()

  it.each(PAGES)("reads %s from the Settings namespace", (file) => {
    expect(SOURCES.find((source) => source.file === file)?.text).toMatch(/const NS = "Settings"/)
  })

  it("finds every key the page can render", () => {
    expect(KEYS.length).toBeGreaterThanOrEqual(20)
    expect(KEYS).toContain("ProofingCategoryTitle")
  })

  it.each(KEYS)("resolves Settings/%s", (key) => {
    expect(resolves(bundle, "Settings", key), `Settings/${key} is missing from the merged bundle`).toBe(true)
  })

  it("reads the broken language notice in the Settings namespace", () => {
    expect(resolves(bundle, "Settings", "ProofingLanguageBrokenFormat")).toBe(true)
  })

  it.each(["ProofingPersonalCount_one", "ProofingPersonalCount_other"])("keeps %s a slot for the count", (key) => {
    expect(bundle.Settings?.[key] ?? "").toContain("{count}")
  })
})
