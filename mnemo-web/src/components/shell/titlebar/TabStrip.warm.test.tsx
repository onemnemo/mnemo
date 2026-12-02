// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { TabStrip, type StripTab } from "./TabStrip"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const tabs: readonly StripTab[] = [
  { id: "a", title: "Anatomy", icon: "file-text", emoji: null },
  { id: "b", title: "Biology", icon: "file-text", emoji: null },
]

let container: HTMLElement
let root: Root
const warm = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  warm.mockClear()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root.render(
      <TabStrip
        tabs={tabs}
        activeId="a"
        canClose
        onSelect={() => {}}
        onClose={() => {}}
        onCloseScope={() => {}}
        onReorder={() => {}}
        onAdd={() => {}}
        onWarm={warm}
      />,
    )
  })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

const tab = (id: string) => container.querySelector<HTMLElement>(`[data-tab-id="${id}"]`)!

function hover(el: HTMLElement, type: "pointerover" | "pointerout"): void {
  // React derives enter and leave from over and out.
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: document.body }))
  })
}

describe("tab warm-up", () => {
  it("warms an inactive tab after the pointer rests on it", () => {
    hover(tab("b"), "pointerover")
    act(() => vi.advanceTimersByTime(79))
    expect(warm).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(warm).toHaveBeenCalledExactlyOnceWith("b")
  })

  it("does nothing when the pointer leaves first", () => {
    hover(tab("b"), "pointerover")
    act(() => vi.advanceTimersByTime(40))
    hover(tab("b"), "pointerout")
    act(() => vi.advanceTimersByTime(200))
    expect(warm).not.toHaveBeenCalled()
  })

  it("does nothing for the active tab", () => {
    hover(tab("a"), "pointerover")
    act(() => vi.advanceTimersByTime(200))
    expect(warm).not.toHaveBeenCalled()
  })

  it("warms an inactive tab once keyboard focus has rested on it", () => {
    act(() => tab("b").focus())
    expect(warm).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(80))
    expect(warm).toHaveBeenCalledExactlyOnceWith("b")
  })

  it("does not warm tabs the arrow keys pass over", () => {
    act(() => tab("b").focus())
    act(() => vi.advanceTimersByTime(30))
    act(() => tab("a").focus())
    act(() => tab("b").focus())
    act(() => vi.advanceTimersByTime(30))
    act(() => tab("b").blur())
    act(() => vi.advanceTimersByTime(300))
    expect(warm).not.toHaveBeenCalled()
  })

  it("does not warm the active tab on focus", () => {
    act(() => tab("a").focus())
    expect(warm).not.toHaveBeenCalled()
  })

  it("warms an inactive tab at once when it is pressed", () => {
    act(() => {
      tab("b").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))
    })
    expect(warm).toHaveBeenCalledExactlyOnceWith("b")
  })

  it("does not warm on a middle press, which closes the tab", () => {
    act(() => {
      tab("b").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 1 }))
    })
    expect(warm).not.toHaveBeenCalled()
  })

  it("does not warm the active tab on a press", () => {
    act(() => {
      tab("a").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }))
    })
    expect(warm).not.toHaveBeenCalled()
  })
})
