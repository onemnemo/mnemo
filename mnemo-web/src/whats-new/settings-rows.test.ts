import { describe, expect, it } from "vitest"

import { SETTINGS_SCHEMA } from "@/settings/schema"
import type { SettingsRow } from "@/settings/types"

import { SHOW_WHATS_NEW_KEY } from "./launch"

function rows(category: string): SettingsRow[] {
  return SETTINGS_SCHEMA.find((c) => c.id === category)!.groups.flatMap((g) => g.rows)
}

describe("Settings rows for what's new", () => {
  it("offers the toggle under Updates, on by default", () => {
    const row = rows("Updates").find((r) => "key" in r && r.key === SHOW_WHATS_NEW_KEY)
    expect(row).toMatchObject({ kind: "toggle", defaultValue: true })
  })

  it("opens the local release notes from the Release notes row", () => {
    const row = rows("Updates").find((r) => "id" in r && r.id === "release-notes")
    expect(row).toMatchObject({ kind: "action", action: "open-release-notes" })
    expect(row).not.toHaveProperty("href")
  })

  it("keeps the sample preview out of developer settings", () => {
    const category = SETTINGS_SCHEMA.find((c) => c.id === "Developer")!
    expect(category.visible?.({ developerGateUnlocked: true, developerMode: false, syncAvailable: false })).toBe(false)
    expect(category.visible?.({ developerGateUnlocked: true, developerMode: true, syncAvailable: false })).toBe(true)
    expect(rows("Developer").some((r) => "id" in r && r.id === "preview-whats-new")).toBe(false)
  })
})
