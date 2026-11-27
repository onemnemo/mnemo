// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { EdgeStrip } from "./EdgeStrip"
import { EDGE_CLOSE_DELAY, EDGE_OPEN_DELAY, useEdgeReveal } from "./useEdgeReveal"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Harness({ enabled, collapsed }: { enabled: boolean; collapsed: boolean }) {
  const edge = useEdgeReveal({ enabled, collapsed })
  return (
    <div>
      {edge.active ? <EdgeStrip stripProps={edge.stripProps} /> : null}
      <nav data-testid="sheet" data-shown={edge.shown} ref={edge.sheetRef} {...edge.sheetProps}>
        <button type="button" data-testid="inside">
          row
        </button>
        <button type="button" data-testid="menu-trigger" aria-haspopup="menu" aria-expanded="false">
          more
        </button>
        <div role="treeitem" aria-expanded="true" data-testid="open-folder">
          folder
        </div>
      </nav>
    </div>
  )
}

let host: HTMLDivElement
let root: Root

function render(enabled = true, collapsed = true) {
  act(() => root.render(<Harness enabled={enabled} collapsed={collapsed} />))
}

const strip = () => host.querySelector<HTMLElement>('[data-testid="edge-strip"]')
const sheet = () => host.querySelector<HTMLElement>('[data-testid="sheet"]')!
const isShown = () => sheet().dataset.shown === "true"

function fire(el: Element, type: string, extra: Record<string, unknown> = {}) {
  act(() => {
    const event = new (globalThis.PointerEvent ?? Event)(type, { bubbles: true })
    for (const [key, value] of Object.entries(extra)) Object.defineProperty(event, key, { value })
    el.dispatchEvent(event)
  })
}

const enter = (el: Element, extra?: Record<string, unknown>) => fire(el, "pointerover", extra)
const leave = (el: Element) => fire(el, "pointerout")

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  document.body.innerHTML = ""
  vi.useRealTimers()
})

describe("the edge strip", () => {
  it("exists only while the sidebar is collapsed and the setting is on", () => {
    render(true, true)
    expect(strip()).not.toBeNull()
    render(true, false)
    expect(strip()).toBeNull()
    render(false, true)
    expect(strip()).toBeNull()
  })

  it("opens the sheet after the intent delay and not before", () => {
    render()
    enter(strip()!)
    advance(EDGE_OPEN_DELAY - 10)
    expect(isShown()).toBe(false)
    advance(20)
    expect(isShown()).toBe(true)
  })

  it("marks the sheet while it is out, so an editor leaves Escape to it", () => {
    render()
    expect(sheet().hasAttribute("data-edge-shown")).toBe(false)
    enter(strip()!)
    advance(EDGE_OPEN_DELAY + 10)
    expect(sheet().hasAttribute("data-edge-shown")).toBe(true)
  })

  it("does not open when the pointer passes through", () => {
    render()
    enter(strip()!)
    advance(EDGE_OPEN_DELAY - 40)
    leave(strip()!)
    advance(500)
    expect(isShown()).toBe(false)
  })
})

describe("the floating sheet", () => {
  function open() {
    render()
    enter(strip()!)
    advance(EDGE_OPEN_DELAY)
    enter(sheet())
    expect(isShown()).toBe(true)
  }

  it("closes after the grace delay once the pointer leaves", () => {
    open()
    leave(sheet())
    advance(EDGE_CLOSE_DELAY - 20)
    expect(isShown()).toBe(true)
    advance(40)
    expect(isShown()).toBe(false)
  })

  it("stays open when the pointer comes back inside the grace delay", () => {
    open()
    leave(sheet())
    advance(EDGE_CLOSE_DELAY - 50)
    enter(sheet())
    advance(1000)
    expect(isShown()).toBe(true)
  })

  it("stays open while a menu is open and closes once it is gone", () => {
    open()
    const menu = document.createElement("div")
    menu.setAttribute("role", "menu")
    menu.setAttribute("data-state", "open")
    document.body.appendChild(menu)
    leave(sheet())
    advance(EDGE_CLOSE_DELAY * 3)
    expect(isShown()).toBe(true)
    menu.remove()
    advance(EDGE_CLOSE_DELAY * 2)
    expect(isShown()).toBe(false)
  })

  it("stays open while a trigger inside it reports an open popover", () => {
    open()
    const trigger = host.querySelector('[data-testid="menu-trigger"]')!
    trigger.setAttribute("aria-expanded", "true")
    leave(sheet())
    advance(EDGE_CLOSE_DELAY * 3)
    expect(isShown()).toBe(true)
  })

  it("closes even when a tree folder inside it is expanded", () => {
    open()
    leave(sheet())
    advance(EDGE_CLOSE_DELAY + 20)
    expect(isShown()).toBe(false)
  })

  it("stays open while keyboard focus is inside and closes when it leaves", () => {
    const matches = vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":focus-visible" ? true : Element.prototype.matches.call(this, selector)
    })
    open()
    const inside = host.querySelector<HTMLElement>('[data-testid="inside"]')!
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }))
    act(() => inside.focus())
    leave(sheet())
    advance(EDGE_CLOSE_DELAY * 3)
    expect(isShown()).toBe(true)
    act(() => inside.blur())
    advance(EDGE_CLOSE_DELAY + 20)
    expect(isShown()).toBe(false)
    matches.mockRestore()
  })

  it("does not hold on focus a closing menu hands back after Escape", () => {
    const matches = vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":focus-visible" ? true : Element.prototype.matches.call(this, selector)
    })
    open()
    const inside = host.querySelector<HTMLElement>('[data-testid="inside"]')!
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }))
    act(() => inside.focus())
    leave(sheet())
    advance(EDGE_CLOSE_DELAY + 20)
    expect(isShown()).toBe(false)
    matches.mockRestore()
  })

  it("does not hold on pointer focus from a click", () => {
    const matches = vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":focus-visible" ? false : Element.prototype.matches.call(this, selector)
    })
    open()
    const inside = host.querySelector<HTMLElement>('[data-testid="inside"]')!
    act(() => inside.focus())
    leave(sheet())
    advance(EDGE_CLOSE_DELAY + 20)
    expect(isShown()).toBe(false)
    matches.mockRestore()
  })

  it("ignores a closed dialog that stays mounted hidden", () => {
    open()
    const hiddenDialog = document.createElement("div")
    hiddenDialog.setAttribute("role", "dialog")
    hiddenDialog.setAttribute("aria-hidden", "true")
    hiddenDialog.setAttribute("inert", "")
    document.body.appendChild(hiddenDialog)
    const closedListbox = document.createElement("div")
    closedListbox.setAttribute("role", "listbox")
    document.body.appendChild(closedListbox)
    leave(sheet())
    advance(EDGE_CLOSE_DELAY + 20)
    expect(isShown()).toBe(false)
  })

  it("holds for an open menu surface", () => {
    open()
    const menu = document.createElement("div")
    menu.setAttribute("role", "menu")
    menu.setAttribute("data-state", "open")
    document.body.appendChild(menu)
    leave(sheet())
    advance(EDGE_CLOSE_DELAY * 3)
    expect(isShown()).toBe(true)
  })

  it("holds for an open popover", () => {
    open()
    const wrapper = document.createElement("div")
    wrapper.setAttribute("data-radix-popper-content-wrapper", "")
    const popover = document.createElement("div")
    popover.setAttribute("role", "dialog")
    popover.setAttribute("data-state", "open")
    wrapper.appendChild(popover)
    document.body.appendChild(wrapper)
    leave(sheet())
    advance(EDGE_CLOSE_DELAY * 3)
    expect(isShown()).toBe(true)
    wrapper.remove()
  })

  it("closes at once when a full dialog opens, even with the pointer inside", async () => {
    open()
    enter(sheet())
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    dialog.setAttribute("data-state", "open")
    document.body.appendChild(dialog)
    await act(async () => {
      await Promise.resolve()
    })
    expect(isShown()).toBe(false)
    dialog.remove()
  })

  it("does not open when a left-edge press starts a window resize", () => {
    render(true, true)
    enter(strip()!)
    fire(strip()!, "pointerdown")
    advance(EDGE_OPEN_DELAY * 3)
    expect(isShown()).toBe(false)
  })

  it("releases a press made while docked once the sidebar collapses", () => {
    render(true, false)
    fire(sheet(), "pointerdown")
    render(true, true)
    enter(strip()!)
    advance(EDGE_OPEN_DELAY)
    enter(sheet())
    leave(sheet())
    advance(EDGE_CLOSE_DELAY + 20)
    expect(isShown()).toBe(false)
  })

  it("does not open for a touch pointer or with a button held", () => {
    render()
    enter(strip()!, { pointerType: "touch" })
    advance(EDGE_OPEN_DELAY * 2)
    expect(isShown()).toBe(false)
    enter(strip()!, { buttons: 1 })
    advance(EDGE_OPEN_DELAY * 2)
    expect(isShown()).toBe(false)
  })

  it("stays open during a press that started inside until it is released", () => {
    open()
    fire(host.querySelector('[data-testid="inside"]')!, "pointerdown")
    leave(sheet())
    advance(EDGE_CLOSE_DELAY * 3)
    expect(isShown()).toBe(true)
    act(() => {
      document.dispatchEvent(new Event("pointerup"))
    })
    advance(EDGE_CLOSE_DELAY + 20)
    expect(isShown()).toBe(false)
  })

  it("closes at once on Escape", () => {
    open()
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    expect(isShown()).toBe(false)
  })

  it("closes when the sidebar is docked", () => {
    open()
    render(true, false)
    expect(isShown()).toBe(false)
  })
})
