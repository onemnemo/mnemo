// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Tabs } from "./tabs"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ITEMS = [
  { value: "a", label: "Alpha", icon: "notes/table" },
  { value: "b", label: "Beta" },
  { value: "c", label: "Gamma" },
] as const

let container: HTMLElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function mount(value: string, onChange: (next: string) => void = () => {}) {
  act(() =>
    root.render(
      <StrictMode>
        <Tabs items={ITEMS} value={value} onChange={onChange} label="Views" />
      </StrictMode>,
    ),
  )
}

function tabs(): HTMLButtonElement[] {
  return [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
}

function press(el: Element, key: string) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
  act(() => void el.dispatchEvent(event))
  return event
}

describe("Tabs", () => {
  it("draws a named tablist of tabs and marks the chosen one", () => {
    mount("b")
    expect(container.querySelector('[role="tablist"]')?.getAttribute("aria-label")).toBe("Views")
    expect(tabs().map((tab) => tab.textContent)).toEqual(["Alpha", "Beta", "Gamma"])
    expect(tabs().map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "true", "false"])
    expect(tabs().every((tab) => tab.type === "button")).toBe(true)
  })

  it("makes only the chosen tab a tab stop, and the first when none is chosen", () => {
    mount("c")
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([-1, -1, 0])
    mount("missing")
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([0, -1, -1])
  })

  it("draws the icon only for an item that has one", () => {
    mount("a")
    expect(tabs()[0].querySelector("svg")).not.toBeNull()
    expect(tabs()[1].querySelector("svg")).toBeNull()
  })

  it("moves focus with the arrows, wrapping at both ends, without choosing", () => {
    const onChange = vi.fn()
    mount("a", onChange)
    tabs()[0].focus()
    expect(press(tabs()[0], "ArrowRight").defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(tabs()[1])
    press(tabs()[1], "ArrowRight")
    press(tabs()[2], "ArrowRight")
    expect(document.activeElement).toBe(tabs()[0])
    press(tabs()[0], "ArrowLeft")
    expect(document.activeElement).toBe(tabs()[2])
    expect(onChange).not.toHaveBeenCalled()
  })

  it("jumps to the ends with Home and End", () => {
    mount("b")
    tabs()[1].focus()
    press(tabs()[1], "End")
    expect(document.activeElement).toBe(tabs()[2])
    press(tabs()[2], "Home")
    expect(document.activeElement).toBe(tabs()[0])
  })

  it("leaves Enter and Space to the button, so the browser's own click chooses", () => {
    mount("a")
    expect(press(tabs()[1], "Enter").defaultPrevented).toBe(false)
    expect(press(tabs()[1], " ").defaultPrevented).toBe(false)
  })

  it("chooses on a click and calls onChange once with the value", () => {
    const onChange = vi.fn()
    mount("a", onChange)
    act(() => tabs()[2].click())
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith("c")
  })

  it("draws the underline on the chosen tab only", () => {
    mount("b")
    expect(tabs().map((tab) => tab.querySelector('[data-slot="tab-underline"]') !== null)).toEqual([false, true, false])
    mount("c")
    expect(tabs().map((tab) => tab.querySelector('[data-slot="tab-underline"]') !== null)).toEqual([false, false, true])
  })

  it("fills the chosen tab in the pill style, with no underline and no rule", () => {
    act(() =>
      root.render(
        <StrictMode>
          <Tabs items={ITEMS} value="b" onChange={() => {}} label="Views" variant="pill" />
        </StrictMode>,
      ),
    )
    expect(container.querySelector('[data-slot="tab-underline"]')).toBeNull()
    expect(container.querySelector(".bg-line")).toBeNull()
    expect(tabs().map((tab) => tab.classList.contains("bg-frame-active"))).toEqual([false, true, false])
  })

  it("draws the focus ring inside the tab, because the scrolling list would clip an outside ring", () => {
    mount("a")
    for (const tab of tabs()) {
      expect(tab.className).toContain("-outline-offset-2")
      expect(tab.className).not.toContain("outline-offset-1")
    }
  })

  it("adds no tooltip that repeats the label, and does not scale on press", () => {
    mount("a")
    for (const tab of tabs()) {
      expect(tab.hasAttribute("title")).toBe(false)
      expect(tab.className).not.toContain("active:scale")
    }
  })

  describe("the mouse wheel", () => {
    function list(scrollWidth: number, clientWidth: number, start = 0) {
      const el = container.querySelector<HTMLElement>('[role="tablist"]')!
      let left = start
      Object.defineProperty(el, "scrollWidth", { configurable: true, value: scrollWidth })
      Object.defineProperty(el, "clientWidth", { configurable: true, value: clientWidth })
      Object.defineProperty(el, "scrollLeft", {
        configurable: true,
        get: () => left,
        set: (next: number) => {
          left = Math.max(0, Math.min(scrollWidth - clientWidth, next))
        },
      })
      return el
    }

    function wheel(el: Element, deltaX: number, deltaY: number) {
      const event = new WheelEvent("wheel", { deltaX, deltaY, bubbles: true, cancelable: true })
      act(() => void el.dispatchEvent(event))
      return event
    }

    it("scrolls an overflowing list sideways by a vertical delta and keeps the page still", () => {
      mount("a")
      const el = list(500, 200)
      const event = wheel(el, 0, 60)
      expect(el.scrollLeft).toBe(60)
      expect(event.defaultPrevented).toBe(true)
    })

    it("lets the page scroll once the list is at its end", () => {
      mount("a")
      const end = list(500, 200, 300)
      expect(wheel(end, 0, 60).defaultPrevented).toBe(false)
      expect(end.scrollLeft).toBe(300)
      const start = list(500, 200, 0)
      expect(wheel(start, 0, -60).defaultPrevented).toBe(false)
    })

    it("lets the page scroll when nothing overflows", () => {
      mount("a")
      const el = list(200, 200)
      expect(wheel(el, 0, 60).defaultPrevented).toBe(false)
    })

    it("leaves a zoom gesture to the browser", () => {
      mount("a")
      const el = list(500, 200)
      const event = new WheelEvent("wheel", { deltaY: 60, ctrlKey: true, bubbles: true, cancelable: true })
      act(() => void el.dispatchEvent(event))
      expect(event.defaultPrevented).toBe(false)
      expect(el.scrollLeft).toBe(0)
    })

    it("leaves a mostly horizontal wheel to the browser", () => {
      mount("a")
      const el = list(500, 200)
      expect(wheel(el, 80, 10).defaultPrevented).toBe(false)
      expect(el.scrollLeft).toBe(0)
    })
  })
})
