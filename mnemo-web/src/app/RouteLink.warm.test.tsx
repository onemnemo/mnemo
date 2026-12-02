// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const warm = vi.hoisted(() => ({ warmTabRoute: vi.fn(), warmTabData: vi.fn() }))
vi.mock("@/app/prefetch", () => warm)
const router = vi.hoisted(() => ({ navigateTo: vi.fn() }))
vi.mock("@/app/router", () => router)

const { RouteLink } = await import("./RouteLink")
const { resetPointerForTests, WARM_ON_HOVER_MS } = await import("./hover-warm")

let container: HTMLElement
let root: Root
const entered = vi.fn()
const pressed = vi.fn()

function render(to: string): HTMLButtonElement {
  act(() => {
    root.render(
      <StrictMode>
        <RouteLink to={to} onPointerEnter={entered} onPointerDown={pressed}>
          Link
        </RouteLink>
      </StrictMode>,
    )
  })
  return container.querySelector("button")!
}

function pointer(el: Element, type: "pointerover" | "pointerout" | "pointerdown", button = 0): void {
  act(() => {
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, button, relatedTarget: document.body }))
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  resetPointerForTests()
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe("a route link", () => {
  it("warms the page's data once the pointer rests on it, under StrictMode", () => {
    const link = render("#/notes/n1")
    window.dispatchEvent(new Event("pointermove"))

    pointer(link, "pointerover")
    act(() => vi.advanceTimersByTime(WARM_ON_HOVER_MS))

    expect(warm.warmTabData).toHaveBeenCalledExactlyOnceWith("notes/n1")
    expect(entered).toHaveBeenCalledTimes(1)
  })

  it("warms the page at once on a press, and the click still navigates", () => {
    const link = render("#/notes/n1")

    pointer(link, "pointerdown")
    act(() => link.click())

    expect(warm.warmTabRoute).toHaveBeenCalledExactlyOnceWith("notes/n1")
    expect(pressed).toHaveBeenCalledTimes(1)
    expect(router.navigateTo).toHaveBeenCalledWith("#/notes/n1")
  })

  it("does not warm on a right press, which opens a menu", () => {
    const link = render("#/notes/n1")

    pointer(link, "pointerdown", 2)

    expect(warm.warmTabRoute).not.toHaveBeenCalled()
  })

  it("leaves nothing pending once it is gone", () => {
    const link = render("#/notes/n1")
    window.dispatchEvent(new Event("pointermove"))

    pointer(link, "pointerover")
    act(() => root.unmount())
    act(() => vi.advanceTimersByTime(WARM_ON_HOVER_MS * 2))

    expect(warm.warmTabData).not.toHaveBeenCalled()
    root = createRoot(container)
  })
})
