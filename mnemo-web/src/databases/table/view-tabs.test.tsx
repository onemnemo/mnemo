// @vitest-environment jsdom

import { act, StrictMode, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useI18nStore } from "@/i18n/store"

import type { TabActions } from "./use-tab-actions"
import { ViewTabs, type ViewTab } from "./ViewTabs"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NAMES = { DatabaseViewSettings: "View settings", DatabaseDuplicateView: "Duplicate view", DatabaseDeleteView: "Delete view", DatabaseViewMoveLeft: "Move left", DatabaseViewMoveRight: "Move right", DatabaseViewName: "View name" }
const VIEWS: ViewTab[] = [
  { id: "a", name: "All", label: "All", icon: "table" },
  { id: "b", name: "", label: "Board" },
  { id: "c", name: "Mine", label: "Mine" },
]

let host: HTMLElement
let root: Root
let actions: { [K in keyof TabActions]: ReturnType<typeof vi.fn> }
const onChange = vi.fn()
const onSettings = vi.fn()
const onDelete = vi.fn()
let setViews: (views: readonly ViewTab[]) => void = () => undefined

beforeEach(() => {
  vi.useFakeTimers()
  useI18nStore.setState({ language: "en", bundle: { NotesEditor: NAMES } })
  // jsdom has no layout: every tab is 98 wide with a gap of 2, and the list starts at 0.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(98)
  actions = { rename: vi.fn(), duplicate: vi.fn(() => Promise.resolve("copy")), move: vi.fn(() => Promise.resolve(true)), remove: vi.fn() }
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  useI18nStore.setState({ bundle: {} })
})

function mount(value: string, views: readonly ViewTab[] = VIEWS) {
  function Host() {
    const [shown, setShown] = useState(views)
    setViews = setShown
    return <ViewTabs views={shown} value={value} onChange={onChange} label="Views" panelId="panel" actions={actions as unknown as TabActions} onSettings={onSettings} onDelete={onDelete} />
  }
  act(() =>
    root.render(
      <StrictMode>
        <Host />
      </StrictMode>,
    ),
  )
}

const tabs = () => [...host.querySelectorAll<HTMLButtonElement>("[role='tab']")]
const names = () => tabs().map((tab) => tab.textContent)
const menu = () => document.querySelector<HTMLElement>("[role='menu']")
const item = (label: string) => [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent === label)
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(20)))

function pointer(el: Element, type: string, init: PointerEventInit = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, ...init })
  Object.assign(event, { pointerId: 1, pointerType: init.pointerType ?? "mouse" })
  act(() => void el.dispatchEvent(event))
}

function drag(tab: Element, from: number, to: number) {
  pointer(tab, "pointerdown", { clientX: from })
  pointer(tab, "pointermove", { clientX: (from + to) / 2 })
  pointer(tab, "pointermove", { clientX: to })
}

function release(tab: HTMLElement) {
  pointer(tab, "pointerup", { buttons: 0 })
  act(() => tab.click())
}

function press(el: Element, key: string) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
  act(() => void el.dispatchEvent(event))
  return event
}

describe("choosing a view", () => {
  it("switches on a click of another tab, and opens the menu on a click of the open one", () => {
    mount("a")
    act(() => tabs()[1].click())
    expect(onChange).toHaveBeenCalledExactlyOnceWith("b")
    expect(menu()).toBeNull()

    act(() => tabs()[0].click())
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(menu()).not.toBeNull()
  })

  it("leaves the press to move the focus, so what is being typed elsewhere is written", () => {
    mount("a")
    const event = new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, buttons: 1 })
    act(() => void tabs()[0].dispatchEvent(Object.assign(event, { pointerId: 1, pointerType: "mouse" })))
    expect(event.defaultPrevented).toBe(false)
    expect(menu()).toBeNull()
  })

  it("does the same from the keyboard", () => {
    mount("a")
    press(tabs()[1], "Enter")
    expect(onChange).toHaveBeenCalledExactlyOnceWith("b")
    expect(menu()).toBeNull()

    press(tabs()[0], "Enter")
    expect(menu()).not.toBeNull()
  })

  it("moves focus along the tabs with the arrows without choosing", () => {
    mount("a")
    act(() => tabs()[0].focus())
    press(tabs()[0], "ArrowRight")
    expect(document.activeElement).toBe(tabs()[1])
    press(tabs()[1], "End")
    expect(document.activeElement).toBe(tabs()[2])
    expect(onChange).not.toHaveBeenCalled()
  })

  it("makes only the open tab a stop, and only it shows the arrow", () => {
    mount("b")
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([-1, 0, -1])
    expect(tabs().map((tab) => tab.querySelector(".lucide-chevron-down") !== null)).toEqual([false, true, false])
  })
})

describe("the menu", () => {
  it("opens for another tab on a right press without switching to it", () => {
    mount("a")
    pointer(tabs()[2], "contextmenu", { button: 2, buttons: 2 })
    expect(menu()).not.toBeNull()
    expect(menu()!.querySelector("input")!.value).toBe("Mine")
    expect(onChange).not.toHaveBeenCalled()

    act(() => item("Duplicate view")!.click())
    expect(actions.duplicate).toHaveBeenCalledExactlyOnceWith("c")
  })

  it("renames on Return, and on any other way out of the menu", async () => {
    mount("a")
    const type = (text: string) => {
      const input = menu()!.querySelector("input")!
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text)
        input.dispatchEvent(new Event("input", { bubbles: true }))
      })
      return input
    }
    act(() => tabs()[0].click())
    press(type("Every page"), "Enter")
    await settle()
    expect(menu()).toBeNull()
    expect(actions.rename).toHaveBeenCalledExactlyOnceWith("a", "Every page")

    act(() => tabs()[0].click())
    press(type("Some pages"), "Escape")
    await settle()
    expect(menu()).toBeNull()
    expect(actions.rename).toHaveBeenLastCalledWith("a", "Some pages")
  })

  it("shows the layout's name as the hint of a view nobody named", () => {
    mount("b")
    act(() => tabs()[1].click())
    expect(menu()!.querySelector("input")!.value).toBe("")
    expect(menu()!.querySelector("input")!.placeholder).toBe("Board")
  })

  it("opens the settings and asks to delete once it has closed", async () => {
    mount("a")
    pointer(tabs()[2], "contextmenu", { button: 2, buttons: 2 })
    act(() => item("View settings")!.click())
    await settle()
    expect(onSettings).toHaveBeenCalledExactlyOnceWith("c")

    pointer(tabs()[1], "contextmenu", { button: 2, buttons: 2 })
    act(() => item("Delete view")!.click())
    await settle()
    expect(onDelete).toHaveBeenCalledExactlyOnceWith("b")
  })

  it("moves one place, and not past the ends", () => {
    mount("a")
    pointer(tabs()[1], "contextmenu", { button: 2, buttons: 2 })
    act(() => item("Move left")!.click())
    expect(actions.move).toHaveBeenLastCalledWith("b", null)
    expect(names()).toEqual(["Board", "All", "Mine"])

    pointer(tabs()[0], "contextmenu", { button: 2, buttons: 2 })
    expect(item("Move left")!.hasAttribute("data-disabled")).toBe(true)
  })

  it("has no moves and no delete while there is one view", () => {
    mount("a", [VIEWS[0]])
    act(() => tabs()[0].click())
    expect(item("Move left")).toBeUndefined()
    expect(item("Delete view")!.hasAttribute("data-disabled")).toBe(true)
  })
})

describe("dragging", () => {
  it("puts a tab where it is dropped and keeps it there until the host answers", () => {
    mount("a")
    drag(tabs()[0], 50, 270)
    expect(tabs()[0].style.transform).toBe("translateX(200px)")
    release(tabs()[0])

    expect(actions.move).toHaveBeenCalledExactlyOnceWith("a", "c")
    expect(names()).toEqual(["Board", "Mine", "All"])
    expect(menu()).toBeNull()
    expect(onChange).not.toHaveBeenCalled()

    act(() => setViews([VIEWS[1], VIEWS[2], VIEWS[0]]))
    expect(names()).toEqual(["Board", "Mine", "All"])
    act(() => setViews(VIEWS))
    expect(names()).toEqual(["All", "Board", "Mine"])
  })

  it("goes back when the host refuses", async () => {
    actions.move.mockResolvedValue(false)
    mount("a")
    drag(tabs()[2], 250, 10)
    release(tabs()[2])
    expect(names()).toEqual(["Mine", "All", "Board"])
    await settle()
    expect(names()).toEqual(["All", "Board", "Mine"])
  })

  it("gives up on Escape, and the click that ends the press does nothing", () => {
    mount("a")
    drag(tabs()[1], 150, 10)
    press(document.body, "Escape")
    release(tabs()[1])
    expect(actions.move).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
    expect(tabs()[1].style.transform).toBe("")
  })

  it("gives up when the views change under it", () => {
    mount("a")
    drag(tabs()[0], 50, 290)
    act(() => setViews([VIEWS[0], VIEWS[1]]))
    expect(tabs()[0].style.transform).toBe("")
    release(tabs()[0])
    expect(actions.move).not.toHaveBeenCalled()
    expect(names()).toEqual(["All", "Board"])
  })

  it("takes a press that hardly moves as a click", () => {
    mount("a")
    drag(tabs()[1], 150, 152)
    release(tabs()[1])
    expect(onChange).toHaveBeenCalledExactlyOnceWith("b")
    expect(actions.move).not.toHaveBeenCalled()
  })

  it("leaves a finger to scroll the list", () => {
    mount("a")
    pointer(tabs()[0], "pointerdown", { clientX: 50, pointerType: "touch" })
    pointer(tabs()[0], "pointermove", { clientX: 270, pointerType: "touch" })
    expect(tabs()[0].style.transform).toBe("")
  })
})
