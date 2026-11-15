// @vitest-environment jsdom

/**
 * The contract AppIcon exists to keep: a caller names an icon and gets a correctly sized,
 * currentColor-tinted glyph, without knowing or caring whether it came from lucide or
 * from the project's own SVG tree.
 */

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { AppIcon } from "./AppIcon"

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function render(node: React.ReactNode) {
  act(() => root.render(<StrictMode>{node}</StrictMode>))
  return container
}

describe("AppIcon", () => {
  it("renders a lucide glyph at the requested size", () => {
    const svg = render(<AppIcon name="house" size={20} />).querySelector("svg")
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute("width")).toBe("20")
    expect(svg?.getAttribute("height")).toBe("20")
  })

  it("renders a project icon at the requested size", () => {
    const host = render(<AppIcon name="common/book" size={20} />).firstElementChild as HTMLElement
    expect(host.querySelector("svg")).not.toBeNull()
    expect(host.style.width).toBe("20px")
    expect(host.style.height).toBe("20px")
  })

  it("defaults to the 1.75 stroke for lucide and drawn art, and lets a caller override it", () => {
    expect(render(<AppIcon name="house" />).querySelector("svg")?.getAttribute("stroke-width")).toBe("1.75")
    expect(render(<AppIcon name="notes/text" />).querySelector("svg")?.getAttribute("stroke-width")).toBe("1.75")
    expect(render(<AppIcon name="house" strokeWidth={2} />).querySelector("svg")?.getAttribute("stroke-width")).toBe("2")
  })

  it("renders a project name aliased to lucide as the lucide glyph", () => {
    const svg = render(<AppIcon name="notes/quote" />).querySelector("svg")
    expect(svg?.getAttribute("class")).toContain("lucide-quote")
  })

  it("draws the page marks at the lighter 1.3 weight", () => {
    for (const name of ["mark-notes", "mark-decks", "mark-maps"]) {
      const svg = render(<AppIcon name={name} />).querySelector("svg")
      expect(svg?.getAttribute("viewBox"), name).toBe("0 0 14 14")
      expect(svg?.getAttribute("stroke-width"), name).toBe("1.3")
    }
  })

  it("draws the owner's lasso at the app stroke", () => {
    const svg = render(<AppIcon name="lasso" />).querySelector("svg")
    expect(svg?.getAttribute("stroke-width")).toBe("1.75")
    expect(svg?.querySelector("path")?.getAttribute("d")).toContain("M10.89 13.82")
  })

  it("puts a caller's class on the svg of a lucide glyph, so a utility like fill-current applies", () => {
    const svg = render(<AppIcon name="common/flag" className="fill-current" />).querySelector("svg")
    expect(svg?.getAttribute("class")).toContain("fill-current")
  })

  it("leaves colour art alone when asked to keep its colours", () => {
    const host = render(<AppIcon name="toast/system_error" preserveColors />).firstElementChild as HTMLElement
    expect(host.querySelector("svg")?.getAttribute("stroke-width")).not.toBe("1.75")
  })

  it("is decorative unless given a title", () => {
    expect(render(<AppIcon name="house" />).querySelector("svg")?.getAttribute("aria-hidden")).toBe("true")

    const labelled = render(<AppIcon name="house" title="Overview" />).querySelector("svg")
    expect(labelled?.getAttribute("aria-label")).toBe("Overview")
    expect(labelled?.getAttribute("role")).toBe("img")
  })

  it("renders nothing for an unknown name rather than breaking the row around it", () => {
    expect(render(<AppIcon name="definitely-not-an-icon" />).childElementCount).toBe(0)
  })
})
