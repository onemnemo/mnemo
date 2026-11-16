import { readdirSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { mergedEnglishBundle, readRepoText, repoFile, resolves } from "@/i18n/test-bundle"

const SOURCES = readdirSync(repoFile("mnemo-web", "src", "whats-new")).filter(
  (name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"),
)
const KEYS = SOURCES.flatMap((name) => {
  const source = readRepoText("mnemo-web", "src", "whats-new", name)
  const called = [...source.matchAll(/t\("(App|Common)", "([A-Za-z0-9_.]+)"/g)].map(
    (match) => [match[1], match[2]] as const,
  )
  // The group labels are looked up through a table rather than a literal call.
  const tabled = [...source.matchAll(/: "(ReleaseNotes[A-Za-z]+)",/g)].map((match) => ["App", match[1]] as const)
  return [...called, ...tabled]
})
const LANGUAGES = ["en", "de", "es", "ja", "nb"] as const

function appKeys(language: string): Record<string, string> {
  const bundle = JSON.parse(readRepoText("Mnemo.Infrastructure", "Languages", `${language}.json`)) as {
    App?: Record<string, string>
  }
  return bundle.App ?? {}
}

describe("What's new translations", () => {
  const bundle = mergedEnglishBundle()

  it("reads strings through keys", () => {
    expect(KEYS.length).toBeGreaterThan(10)
  })

  it.each(KEYS)("resolves %s/%s", (namespace, key) => {
    expect(resolves(bundle, namespace, key), `${namespace}/${key} is missing`).toBe(true)
  })

  it.each(LANGUAGES)("carries every What's new key in %s", (language) => {
    const app = appKeys(language)
    for (const [namespace, key] of KEYS) {
      if (namespace === "App") expect(app[key], `${language} is missing App/${key}`).toBeTypeOf("string")
    }
    expect(app.WhatsNewTitle).toContain("{version}")
  })

  it("carries the settings strings in every language", () => {
    for (const language of LANGUAGES) {
      const settings = (
        JSON.parse(readRepoText("Mnemo.Infrastructure", "Languages", `${language}.json`)) as {
          Settings: Record<string, string>
        }
      ).Settings
      expect(settings.ShowWhatsNew, language).toBeTypeOf("string")
      expect(settings.ShowWhatsNewDescription, language).toBeTypeOf("string")
    }
  })
})
