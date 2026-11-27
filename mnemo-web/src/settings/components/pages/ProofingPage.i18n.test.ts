/**
 * The spelling page and its two dialogs translate through a local `st(key)`
 * bound to the Settings namespace, and the settings schema names two more keys
 * for the nav entry itself. None of those are connected to whether the key
 * exists, and a settings page rendering a raw key where a label should be is the
 * most visible way this surface can look broken.
 *
 * The scrape is over a fixed file list, so a key that moves into a new file
 * loses its cover unless that file is added here.
 */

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

/**
 * The title and subtitle the nav row, the page heading and the search index read.
 *
 * The schema is the only place they are named: the settings chrome draws the
 * heading, not the page. Line endings are normalised first, because the checkout
 * is CRLF and a `\n\n` in the block terminator matches nothing there, which
 * would leave this scrape returning an empty list.
 */
function schemaKeys(source: string): string[] {
  const category = /\{\s*id: "Proofing",[\s\S]*?\},\s*\n\n/.exec(source.replace(/\r\n/g, "\n"))?.[0] ?? ""
  return [...category.matchAll(/(?:title|subtitle): "([A-Za-z0-9_.]+)"/g)].map((match) => match[1])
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
    expect(KEYS).toContain("ProofingSubtitle")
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
