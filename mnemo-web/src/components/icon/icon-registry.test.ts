import { describe, expect, it } from "vitest"

import { allWidgets } from "@/overview/widgets/registry"

import { getIconMarkup, getLucideIcon, hasIcon } from "./icon-registry"
import { LUCIDE_ALIASES } from "./lucide-aliases"

describe("lucide lookup", () => {
  it("resolves a single-word name", () => {
    expect(getLucideIcon("house")).not.toBeNull()
  })

  it("resolves a multi-word name as kebab-case", () => {
    // lucide exports these as NotebookText/SquareStack; the codebase spells them the way
    // lucide's own docs do.
    expect(getLucideIcon("notebook-text")).not.toBeNull()
    expect(getLucideIcon("square-stack")).not.toBeNull()
    expect(getLucideIcon("chevrons-left")).not.toBeNull()
    expect(getLucideIcon("zoom-in")).not.toBeNull()
  })

  it("does not resolve the PascalCase spelling", () => {
    expect(getLucideIcon("House")).toBeNull()
  })

  it("returns null for a glyph the build does not ship", () => {
    // Not a typo: a real lucide icon that is simply not in the curated set. The set is
    // the shipped inventory, so anything outside it has to miss rather than resolve.
    expect(getLucideIcon("arrow-up-wide-narrow")).toBeNull()
    expect(getLucideIcon("definitely-not-an-icon")).toBeNull()
  })
})

describe("project icons", () => {
  it("resolves a categorised name to inline markup", () => {
    const markup = getIconMarkup("common/book")
    expect(markup).toContain("<svg")
  })

  it("tints to currentColor and drops the root size so the component owns it", () => {
    const markup = getIconMarkup("common/book") ?? ""
    expect(markup).toContain("currentColor")
    expect(markup).not.toMatch(/<svg[^>]*\swidth=/i)
    expect(markup).not.toMatch(/<svg[^>]*\sheight=/i)
  })

  it("keeps the source colors when asked", () => {
    // An icon that actually carries literal colors. Most do not, and asserting this
    // against one that is already currentColor proves nothing, because both paths
    // legitimately return the same string.
    expect(getIconMarkup("toast/system_error", true)).toMatch(/(fill|stroke)="#[0-9a-fA-F]+"/)
    expect(getIconMarkup("toast/system_error")).not.toMatch(/(fill|stroke)="#[0-9a-fA-F]+"/)
  })

  it("returns null for a lucide-only name, so the caller falls through to lucide", () => {
    expect(getIconMarkup("house")).toBeNull()
  })

  it("leaves a design token alone when tinting, so a knockout keeps its cut-outs", () => {
    // The recent notes glyph paints its text lines in the page colour over a filled page; tinted to
    // currentColor they would vanish into the page they sit on.
    const markup = getIconMarkup("widgets/recent-notes") ?? ""
    expect(markup).toContain('fill="currentColor"')
    expect(markup).toContain("var(--canvas)")
  })

  it("carries the widget glyphs' stroke attributes under their SVG names", () => {
    // The React spellings were silently ignored by every renderer, which drew each stroke at the
    // initial width with butt caps. The SVG names are what the art actually means.
    for (const name of ["study-goals", "flashcard-memory", "flashcard-tests", "recent-decks", "recent-notes"]) {
      const markup = getIconMarkup(`widgets/${name}`) ?? ""
      expect(markup, name).toContain("stroke-width=")
      expect(markup, name).not.toMatch(/strokeWidth|strokeLinecap|strokeLinejoin/)
    }
  })

  it("wires every purpose-built widget glyph into its library manifest", () => {
    const icons = new Map(allWidgets().map(({ manifest }) => [manifest.widgetId, manifest.icon]))
    const intended = new Map([
      ["mnemo.activity", "widgets/flashcard-stats"],
      ["mnemo.flashcard-memory", "widgets/flashcard-memory"],
      ["mnemo.flashcard-tests", "widgets/flashcard-tests"],
      ["mnemo.recent", "widgets/recent-decks"],
      ["mnemo.recent-notes", "widgets/recent-notes"],
      ["mnemo.study-goals", "widgets/study-goals"],
      ["mnemo.usage-summary", "widgets/usage-summary"],
    ])

    for (const [widgetId, icon] of intended) expect(icons.get(widgetId)).toBe(icon)
  })
})

describe("hasIcon", () => {
  it("covers both sources", () => {
    expect(hasIcon("common/book")).toBe(true)
    expect(hasIcon("house")).toBe(true)
    expect(hasIcon("definitely-not-an-icon")).toBe(false)
  })
})

describe("one weight", () => {
  it("points a project name at the lucide glyph that draws the same idea", () => {
    expect(getIconMarkup("notes/quote")).toContain("<path")
    expect(getLucideIcon("notes/quote")).toBe(getLucideIcon("quote"))
    expect(getLucideIcon("common/layout-sidebar")).toBe(getLucideIcon("panel-left"))
    expect(hasIcon("common/copy")).toBe(true)
  })

  it("keeps the old art for the names the owner chose to keep", () => {
    for (const name of ["notes/text", "notes/width", "common/play"]) {
      expect(LUCIDE_ALIASES[name], name).toBeUndefined()
      expect(getIconMarkup(name), name).toContain("<svg")
    }
  })

  it("points every alias at a lucide glyph that ships", () => {
    for (const [name, target] of Object.entries(LUCIDE_ALIASES)) expect(getLucideIcon(target), name).not.toBeNull()
  })

  it("rewrites the root stroke of kept art, and leaves colour art alone", () => {
    expect(getIconMarkup("notes/text", false, 1.75)).toMatch(/<svg[^>]*stroke-width="1.75"/)
    expect(getIconMarkup("notes/text")).toMatch(/<svg[^>]*stroke-width="2"/)
    expect(getIconMarkup("notes/text", true, 1.75)).toMatch(/<svg[^>]*stroke-width="2"/)
  })

  it("registers the three page marks at 1.3 and the owner's lasso under the toolbar's name", () => {
    for (const name of ["mark-notes", "mark-decks", "mark-maps"]) {
      expect(getIconMarkup(name), name).toMatch(/viewBox="0 0 14 14"[^>]*stroke-width="1.3"/)
    }
    expect(getIconMarkup("lasso")).toContain("M10.89 13.82A6.6 4.9 -12 0 1 7.84 14.17")
  })
})
