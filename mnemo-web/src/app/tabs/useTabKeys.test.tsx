// @vitest-environment jsdom

/**
 * The tab shortcuts and the mouse's side buttons. The keys run through the real keybind
 * provider, so what is pinned is the whole path: the catalog's chord, the matcher, the handler
 * and whether it fires while a text field has focus.
 */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { KeybindProvider } from "@/keybinds/KeybindProvider"
import { useKeybindStore } from "@/keybinds/store"
import type { Keybind } from "@/keybinds/types"

import { emptyModel, modelOf, currentRoute } from "./model"
import { tabs, useTabs } from "./store"
import { useTabKeys } from "./useTabKeys"

vi.mock("@/keybinds/api", () => ({ fetchKeybinds: () => new Promise(() => {}) }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Keys() {
  useTabKeys()
  return <input data-testid="field" />
}

function action(actionId: string, chord: string, allowedDuringTextCapture: boolean): Keybind {
  return {
    actionId,
    namespace: "global",
    scope: "Global",
    enabled: true,
    allowedDuringTextCapture,
    toggleOnRepeat: false,
    bindings: [{ kind: "Chord", chord }],
    isOverridden: false,
  }
}

const CATALOG: Keybind[] = [
  action("tabs.new", "Primary+T", true),
  action("tabs.close", "Primary+W", true),
  action("tabs.reopen", "Primary+Shift+T", true),
  action("tabs.next", "Ctrl+Tab", true),
  action("tabs.previous", "Ctrl+Shift+Tab", true),
  action("tabs.back", "Alt+Left", false),
  action("tabs.forward", "Alt+Right", false),
  action("tabs.jump-1", "Primary+D1", true),
  action("tabs.jump-2", "Primary+D2", true),
  action("tabs.jump-last", "Primary+D9", true),
]

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  useKeybindStore.getState().setKeybinds(CATALOG)
  useTabs.setState({ ...modelOf(["overview", "notes/a", "mindmap/m1"], 1), ready: true })
  act(() => root.render(<KeybindProvider><Keys /></KeybindProvider>))
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useTabs.setState({ ...emptyModel(), ready: false })
  useKeybindStore.getState().setKeybinds([])
})

function press(init: KeyboardEventInit, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

function activeRoute(): string {
  const state = useTabs.getState()
  return currentRoute(state.tabs.find((tab) => tab.key === state.activeKey)!)
}

describe("tab shortcuts", () => {
  it("open a new tab on Home with Ctrl+T", () => {
    press({ key: "t", code: "KeyT", ctrlKey: true })

    expect(useTabs.getState().tabs).toHaveLength(4)
    expect(activeRoute()).toBe("overview")
  })

  it("close the tab with Ctrl+W and bring it back with Ctrl+Shift+T", () => {
    press({ key: "w", code: "KeyW", ctrlKey: true })
    expect(useTabs.getState().tabs.map(currentRoute)).toEqual(["overview", "mindmap/m1"])

    press({ key: "T", code: "KeyT", ctrlKey: true, shiftKey: true })
    expect(useTabs.getState().tabs.map(currentRoute)).toEqual(["overview", "notes/a", "mindmap/m1"])
    expect(activeRoute()).toBe("notes/a")
  })

  it("leave a lone Home tab open on Ctrl+W", () => {
    useTabs.setState({ ...modelOf(["overview"], 0), ready: true })
    const key = useTabs.getState().activeKey
    press({ key: "w", code: "KeyW", ctrlKey: true })

    expect(useTabs.getState().tabs.map(currentRoute)).toEqual(["overview"])
    expect(useTabs.getState().activeKey).toBe(key)
  })

  it("turn a lone page into Home on Ctrl+W", () => {
    useTabs.setState({ ...modelOf(["notes/a"], 0), ready: true })
    press({ key: "w", code: "KeyW", ctrlKey: true })

    expect(useTabs.getState().tabs.map(currentRoute)).toEqual(["overview"])
    expect(useTabs.getState().tabs[0].history).toEqual(["overview"])
  })

  it("cycle with the literal Ctrl+Tab and Ctrl+Shift+Tab, wrapping at the ends", () => {
    press({ key: "Tab", code: "Tab", ctrlKey: true })
    expect(activeRoute()).toBe("mindmap/m1")
    press({ key: "Tab", code: "Tab", ctrlKey: true })
    expect(activeRoute()).toBe("overview")
    press({ key: "Tab", code: "Tab", ctrlKey: true, shiftKey: true })
    expect(activeRoute()).toBe("mindmap/m1")
  })

  it("jump to the nth tab, the last with 9, and ignore a number with no tab", () => {
    press({ key: "1", code: "Digit1", ctrlKey: true })
    expect(activeRoute()).toBe("overview")
    press({ key: "9", code: "Digit9", ctrlKey: true })
    expect(activeRoute()).toBe("mindmap/m1")
    press({ key: "2", code: "Digit2", ctrlKey: true })
    expect(activeRoute()).toBe("notes/a")
  })

  it("work while a text field has focus, which is when the tab verbs matter most", () => {
    const field = host.querySelector("input") as HTMLInputElement
    press({ key: "w", code: "KeyW", ctrlKey: true }, field)

    expect(useTabs.getState().tabs).toHaveLength(2)
  })

  it("step the tab's history with Alt+Left and Alt+Right, and prevent the engine's own", () => {
    tabs.visit("notes/b")

    const left = press({ key: "ArrowLeft", code: "ArrowLeft", altKey: true })
    expect(activeRoute()).toBe("notes/a")
    expect(left.defaultPrevented).toBe(true)

    press({ key: "ArrowRight", code: "ArrowRight", altKey: true })
    expect(activeRoute()).toBe("notes/b")
  })

  it("leave Alt+arrows to a text field, where they move the caret by word", () => {
    tabs.visit("notes/b")
    const field = host.querySelector("input") as HTMLInputElement

    const left = press({ key: "ArrowLeft", code: "ArrowLeft", altKey: true }, field)

    expect(activeRoute()).toBe("notes/b")
    expect(left.defaultPrevented).toBe(false)
  })
})

describe("the mouse's side buttons", () => {
  function release(button: number): MouseEvent {
    const event = new MouseEvent("mouseup", { bubbles: true, cancelable: true, button })
    act(() => {
      window.dispatchEvent(event)
    })
    return event
  }

  it("go back on button 3 and forward on button 4", () => {
    tabs.visit("notes/b")

    const back = release(3)
    expect(activeRoute()).toBe("notes/a")
    expect(back.defaultPrevented).toBe(true)

    release(4)
    expect(activeRoute()).toBe("notes/b")
  })

  it("refuse the click the engine would navigate with, without stepping twice", () => {
    tabs.visit("notes/b")
    release(3)
    const click = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 3 })
    act(() => {
      window.dispatchEvent(click)
    })

    expect(click.defaultPrevented).toBe(true)
    expect(activeRoute()).toBe("notes/a")
  })

  it("leave the other buttons alone", () => {
    tabs.visit("notes/b")
    const middle = release(1)

    expect(middle.defaultPrevented).toBe(false)
    expect(activeRoute()).toBe("notes/b")
  })
})
