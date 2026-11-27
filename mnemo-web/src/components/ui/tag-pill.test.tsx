// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it } from "vitest"

import { TagPill } from "./tag-pill"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement | null = null

function mount(node: React.ReactNode): HTMLDivElement {
  host = document.createElement("div")
  document.body.append(host)
  act(() => createRoot(host as HTMLDivElement).render(node))
  return host
}

afterEach(() => {
  host?.remove()
  host = null
})

describe("TagPill", () => {
  it("draws the tag on a span with its hue", () => {
    const pill = mount(<TagPill hue={210}>math</TagPill>).querySelector("span")
    expect(pill?.textContent).toBe("math")
    expect(pill?.style.getPropertyValue("--tag-hue")).toBe("210")
    expect(pill?.className).toContain("tag-pill")
  })

  it("draws itself on the element it is given", () => {
    const button = mount(
      <TagPill hue={12} asChild className="extra">
        <button type="button">algebra</button>
      </TagPill>,
    ).querySelector("button")
    expect(button?.style.getPropertyValue("--tag-hue")).toBe("12")
    expect(button?.className).toContain("extra")
    expect(button?.className).toContain("tag-pill")
  })
})
