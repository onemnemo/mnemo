// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import { TooltipHost } from "./TooltipHost"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ""
})

describe("TooltipHost", () => {
  it("draws a second line under the label", () => {
    vi.useFakeTimers()
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => root.render(<TooltipHost />))
    const anchor = document.createElement("button")
    anchor.dataset.tooltip = "Minimap: On"
    anchor.dataset.tooltipDetail = "Click for Auto"
    document.body.appendChild(anchor)

    act(() => {
      anchor.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }))
      vi.advanceTimersByTime(500)
    })

    const tip = document.body.querySelector('[role="presentation"]')!
    const lines = [...tip.querySelectorAll("span > span")].map((line) => line.textContent)
    expect(lines).toEqual(["Minimap: On", "Click for Auto"])
    act(() => root.unmount())
  })

  it("shows no hint on a button whose popover is open, and keeps the browser's own away", () => {
    vi.useFakeTimers()
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => root.render(<TooltipHost />))
    const button = document.createElement("button")
    button.title = "Add property"
    button.setAttribute("aria-haspopup", "dialog")
    button.setAttribute("aria-expanded", "true")
    document.body.append(button)
    const hover = () =>
      act(() => {
        button.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }))
        vi.advanceTimersByTime(500)
      })

    hover()
    expect(document.body.querySelector('[role="presentation"]')).toBeNull()
    expect(button.hasAttribute("title")).toBe(false)

    const shown = () => document.body.querySelector('[role="presentation"]')?.textContent
    act(() => void document.dispatchEvent(new PointerEvent("pointerleave")))
    button.setAttribute("aria-expanded", "false")
    hover()
    expect(shown()).toContain("Add property")

    // The mind map's tools open their options beside the button, where a hint covers nothing.
    act(() => void document.dispatchEvent(new PointerEvent("pointerleave")))
    button.setAttribute("aria-haspopup", "true")
    button.setAttribute("aria-expanded", "true")
    hover()
    expect(shown()).toContain("Add property")
    act(() => root.unmount())
  })

  it("keeps a hovered row's hint when a menu moves focus onto it", () => {
    vi.useFakeTimers()
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => root.render(<TooltipHost />))
    const before = document.createElement("button")
    const row = document.createElement("button")
    row.dataset.tooltip = "Grades update due dates"
    document.body.append(before, row)
    before.focus()
    // jsdom has no hover state, so the row reports the pointer resting on it.
    const matches = row.matches.bind(row)
    vi.spyOn(row, "matches").mockImplementation((selector) => selector === ":hover" || matches(selector))

    act(() => {
      row.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }))
      row.focus()
      vi.advanceTimersByTime(500)
    })

    expect(document.body.querySelector('[role="presentation"]')?.textContent).toContain("Grades update due dates")
    act(() => root.unmount())
  })
})
