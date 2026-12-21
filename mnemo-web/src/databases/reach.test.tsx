// @vitest-environment jsdom

import { act, useState } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"

import { NoteOverhangContext } from "@/lib/scroller-context"
import { useContentReach } from "./reach"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Board() {
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  return (
    <div ref={setEl} data-board style={useContentReach(el)}>
      <div data-content />
    </div>
  )
}

afterEach(() => vi.restoreAllMocks())

it("follows the free space beside the note when only that changes", () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return { width: this.hasAttribute("data-content") ? 2000 : 720 } as DOMRect
  })
  const read = window.getComputedStyle.bind(window)
  let reach = 0
  vi.spyOn(window, "getComputedStyle").mockImplementation((el) => {
    const style = read(el)
    return { marginRight: style.marginRight, getPropertyValue: () => `${String(reach)}px` } as unknown as CSSStyleDeclaration
  })
  const host = document.createElement("div")
  const root = createRoot(host)
  const show = (overhang: number) => {
    reach = overhang
    act(() => root.render(<NoteOverhangContext value={overhang}><Board /></NoteOverhangContext>))
    return host.querySelector<HTMLElement>("[data-board]")!.style.marginRight
  }
  expect(show(308)).toBe("-308px")
  expect(show(108)).toBe("-108px")
  act(() => root.unmount())
})
