/**
 * Reading a stored theme value.
 *
 * Two things are being kept apart on purpose: what the user chose, which may be "follow
 * the OS", and what that renders as right now. Collapsing them at load is what turns a
 * "match system" preference into a frozen light or dark on the next launch.
 */

import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { DEFAULT_THEME, resolveThemeId, resolveThemePreference, themeFor, THEMES } from "./themes"

const tokens = readFileSync(new URL("../styles/tokens.css", import.meta.url), "utf-8")

/** The value a theme's block gives a token, from the block that opens at `marker`. */
function tokenIn(marker: string, name: string): string | undefined {
  return new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens.slice(tokens.indexOf(marker)))?.[1]
}

describe("the theme swatches", () => {
  it.each([
    ["light", "[data-theme=\"light\"] {"],
    ["dark", "[data-theme=\"dark\"] {"],
  ])("draw the colours the %s theme uses", (id, marker) => {
    const info = THEMES.find((theme) => theme.id === id)
    expect(info).toBeDefined()
    expect(info?.surfaces).toEqual({
      frame: tokenIn(marker, "frame"),
      canvas: tokenIn(marker, "canvas"),
      ink: tokenIn(marker, "ink"),
      line: tokenIn(marker, "line"),
    })
  })
})

describe("resolveThemeId", () => {
  it("passes a known id through", () => {
    expect(resolveThemeId("dark")).toBe("dark")
  })

  it("migrates the retired four-theme ids to whichever replaced them", () => {
    expect(resolveThemeId("dawn")).toBe("light")
    expect(resolveThemeId("noon")).toBe("light")
    expect(resolveThemeId("dusk")).toBe("dark")
    expect(resolveThemeId("ember")).toBe("dark")
  })

  // Real profiles do not hold lowercase ids. A pre-rehaul install persisted
  // Appearance.Theme in TitleCase ("Dawn", "Dusk", ...), and the settings API hands the
  // SPA that raw value, so this is the actual shape resolveThemeId has to handle. The
  // lowercase-only cases above cannot catch a case-sensitivity regression here; these can.
  it("migrates the retired ids in the TitleCase they are actually stored in", () => {
    expect(resolveThemeId("Dawn")).toBe("light")
    expect(resolveThemeId("Noon")).toBe("light")
    expect(resolveThemeId("Dusk")).toBe("dark")
    expect(resolveThemeId("Ember")).toBe("dark")
  })

  it("migrates the fifth legacy id, New-Dark, regardless of casing", () => {
    expect(resolveThemeId("New-Dark")).toBe("dark")
    expect(resolveThemeId("new-dark")).toBe("dark")
  })

  it("matches a current id regardless of casing", () => {
    expect(resolveThemeId("Dark")).toBe("dark")
    expect(resolveThemeId("DARK")).toBe("dark")
  })

  it("falls back rather than applying a data-theme nothing is styled for", () => {
    expect(resolveThemeId("glass")).toBe(DEFAULT_THEME)
    expect(resolveThemeId(null)).toBe(DEFAULT_THEME)
    expect(resolveThemeId(undefined)).toBe(DEFAULT_THEME)
  })
})

describe("resolveThemePreference", () => {
  it("keeps 'system' as itself, so it can keep following the OS", () => {
    expect(resolveThemePreference("system")).toBe("system")
  })

  it("treats 'System' as the system preference too, not an unknown id", () => {
    expect(resolveThemePreference("System")).toBe("system")
  })

  it("collapses everything else through resolveThemeId", () => {
    expect(resolveThemePreference("ember")).toBe("dark")
    expect(resolveThemePreference("nonsense")).toBe(DEFAULT_THEME)
  })
})

describe("themeFor", () => {
  it("returns an explicit preference unchanged", () => {
    expect(themeFor("dark")).toBe("dark")
    expect(themeFor("light")).toBe("light")
  })

  it("resolves 'system' to something renderable", () => {
    expect(["light", "dark"]).toContain(themeFor("system"))
  })
})
