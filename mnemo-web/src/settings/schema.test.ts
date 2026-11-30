import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { isRowHidden, SETTINGS_SCHEMA, visibleCategories } from "./schema"
import type { SettingsRow } from "./types"

const REGISTRY = fileURLToPath(
  new URL("../../../Mnemo.Host/Settings/SettingsKeyRegistry.cs", import.meta.url),
)

function registeredKeys(): Set<string> {
  const source = readFileSync(REGISTRY, "utf8")
  return new Set([...source.matchAll(/new\("([^"]+)",\s*SettingValueKind\./g)].map((m) => m[1]))
}

function everyRow(): SettingsRow[] {
  return SETTINGS_SCHEMA.flatMap((category) =>
    category.groups.flatMap((group) => group.rows),
  )
}

describe("the settings schema", () => {
  it("names only keys the server exposes", () => {
    const exposed = registeredKeys()
    expect(exposed.size).toBeGreaterThan(20)

    const missing = everyRow()
      .filter((row): row is Extract<SettingsRow, { key: string }> => "key" in row)
      .map((row) => row.key)
      .filter((key) => !exposed.has(key))

    expect(missing).toEqual([])
  })

  it("gives every category a unique id, since the nav selects by it", () => {
    const ids = SETTINGS_SCHEMA.map((category) => category.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("gives every category an icon, so the rail has no gaps in it", () => {
    expect(SETTINGS_SCHEMA.filter((category) => !category.icon)).toEqual([])
  })

  it("leaves a bespoke page's groups empty, because they would not be rendered", () => {
    for (const category of SETTINGS_SCHEMA.filter((c) => c.page)) {
      expect(category.groups).toEqual([])
    }
  })

  it("gives every dropdown and slider option a non-empty value", () => {
    for (const row of everyRow()) {
      if (row.kind !== "dropdown" && row.kind !== "slider") continue
      if (row.localizedValues) continue
      for (const option of row.options) {
        expect(option.value ?? option.labelText ?? option.label).toBeTruthy()
      }
    }
  })

  it("points every action row at a real link, or at nothing at all", () => {
    for (const row of everyRow()) {
      if (row.kind !== "action" || !row.href) continue
      expect(row.href).toMatch(/^https:\/\//)
    }
  })

  it("gives an action row a link or something to run, never both", () => {
    for (const row of everyRow()) {
      if (row.kind !== "action") continue
      expect(row.href && row.action, `${row.id} carries both a link and an action`).toBeFalsy()
    }
  })
})

describe("isRowHidden", () => {
  const context = { developerGateUnlocked: true }

  const unwiredKeys = [
    "Markdown.BlockSpacing",
    "Markdown.LineHeight",
    "Markdown.LetterSpacing",
    "Markdown.CodeFontSize",
    "Markdown.MathFontSize",
    "Markdown.RenderMath",
    "App.EnableGamification",
  ]

  it.each(unwiredKeys)("hides %s", (key) => {
    const row = everyRow().find((r) => "key" in r && r.key === key)
    expect(row, `no row named ${key}`).toBeDefined()
    expect(isRowHidden(row as SettingsRow, context)).toBe(true)
  })

  it("does not hide a sibling row that happens to share a namespace", () => {
    const baseFontSize = everyRow().find((r) => "key" in r && r.key === "Markdown.FontSize")
    expect(baseFontSize).toBeDefined()
    expect(isRowHidden(baseFontSize as SettingsRow, context)).toBe(false)
  })

  it("still gates the developer switch behind the tap gate, not the unwired list", () => {
    const row = everyRow().find((r) => "key" in r && r.key === "App.DeveloperMode")
    expect(row).toBeDefined()
    expect(isRowHidden(row as SettingsRow, { developerGateUnlocked: false })).toBe(true)
    expect(isRowHidden(row as SettingsRow, { developerGateUnlocked: true })).toBe(false)
  })

  it("lists the Developer page only in developer mode", () => {
    const listed = (developerMode: boolean) =>
      visibleCategories({ developerGateUnlocked: true, developerMode, syncAvailable: true }).map((c) => c.id)

    expect(listed(false)).not.toContain("Developer")
    expect(listed(true)).toContain("Developer")
  })

  it("keeps the ids of the Notes and Mindmaps pages, and gives Flashcards a page between them", () => {
    const modules = SETTINGS_SCHEMA.filter((c) => c.section === "modules").map((c) => c.id)
    expect(modules).toEqual(["Editor", "Flashcards", "Mindmap"])
  })

  it("holds the day start row and the review presets action on the Flashcards page", () => {
    const rows = SETTINGS_SCHEMA.find((c) => c.id === "Flashcards")!.groups.flatMap((g) => g.rows)
    expect(rows).toMatchObject([
      { kind: "custom", id: "day-start-hour" },
      { kind: "action", id: "review-presets", action: "open-review-presets" },
      { kind: "custom", id: "shared-limit" },
    ])
  })

  it("offers the editor width as a dropdown over the same four widths", () => {
    const row = everyRow().find((r) => "key" in r && r.key === "Editor.Width")
    expect(row).toMatchObject({ kind: "dropdown", localizedValues: true, defaultValue: "Wide" })
    expect((row as { options: { label: string }[] }).options.map((o) => o.label)).toEqual([
      "SuperCompact",
      "Compact",
      "Wide",
      "SuperWide",
    ])
  })

  it("has no assistant page or assistant keys", () => {
    expect(SETTINGS_SCHEMA.map((c) => c.id)).not.toContain("AITools")
    const keys = everyRow().flatMap((r) => ("key" in r ? [r.key] : []))
    expect(keys.filter((k) => k.startsWith("AI.") || k.startsWith("Chat."))).toEqual([])
    const openTo = everyRow().find((r) => "key" in r && r.key === "App.OpenTo")
    expect(JSON.stringify(openTo)).not.toContain("soma")
  })

  it("lists the Sync page only where the host can sync, and developer mode or sync is on", () => {
    const listed = (syncAvailable: boolean, developerMode = true, syncOn = false) =>
      visibleCategories({ developerGateUnlocked: true, developerMode, syncAvailable, syncOn }).map((c) => c.id)

    expect(listed(false)).not.toContain("Sync")
    expect(listed(true, false)).not.toContain("Sync")
    // A library that already syncs keeps the page, so sync can still be turned off there.
    expect(listed(true, false, true)).toContain("Sync")
    expect(listed(true)).toContain("Sync")
    // Beside the other app pages, right after Updates.
    const order = listed(true)
    expect(order.indexOf("Sync")).toBe(order.indexOf("Updates") + 1)
  })
})
