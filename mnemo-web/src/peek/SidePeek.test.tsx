// @vitest-environment jsdom

/**
 * The panel itself: what it announces, where focus goes, how it is resized, folded and
 * docked, and what happens to an item that is renamed or taken away while it is read.
 *
 * Escape is checked here as well as in the rules module: a caret in the main editor leaves
 * the key unhandled, and only the focus guard stops the panel closing on it.
 */

import { StrictMode, act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { NoteSummaryDto } from "@/api/types"

import { SidePeek } from "./SidePeek"
import { PEEK_DEFAULT_WIDTH, PEEK_MAX_WIDTH, usePeekStore } from "./store"

const mocks = vi.hoisted(() => ({
  notes: [] as { id: string; title: string }[],
  // The list's age, which the subject compares to tell a refreshed list from the one it opened on.
  updatedAt: 1,
  bodyKeys: [] as string[],
}))

vi.mock("@/notes/api", () => ({
  useNotesQuery: () => ({
    data: mocks.notes,
    isSuccess: true,
    dataUpdatedAt: mocks.updatedAt,
    refetch: () => Promise.resolve(),
  }),
}))

// The renderers are lazily loaded and each pulls a module's whole world. What the panel
// owes them is a fresh mount per item and per refresh, which a probe shows directly.
vi.mock("./PeekBody", () => ({
  PeekBody: ({ item }: { item: { kind: string } }) => {
    mocks.bodyKeys.push(item.kind)
    return <div data-testid="peek-body" />
  },
}))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NOTE = { kind: "note", id: "n1" } as const

let container: HTMLElement
let root: Root
let trigger: HTMLButtonElement
let editor: HTMLElement

const initial = usePeekStore.getState()

function render(node: ReactNode = <SidePeek />): void {
  act(() => root.render(<StrictMode>{node}</StrictMode>))
}

function panel(): HTMLElement | null {
  return container.querySelector<HTMLElement>("[role='complementary']")
}

function separator(): HTMLElement {
  const element = container.querySelector<HTMLElement>("[role='separator']")
  expect(element).not.toBeNull()
  return element!
}

function foldLabel(): string {
  return container.querySelector("[aria-label^='PeekExpand']")?.getAttribute("aria-label") ?? ""
}

/** Nudges the store so the panel re-reads the mocked note list. */
function rerender(): void {
  act(() => usePeekStore.setState((s) => ({ nonce: s.nonce + 1 })))
}

function pressEscape(target: EventTarget, defaultPrevented = false): void {
  act(() => {
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    if (defaultPrevented) event.preventDefault()
    target.dispatchEvent(event)
  })
}

function pressKey(target: EventTarget, key: string): void {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })
}

function summary(id: string, title: string): NoteSummaryDto {
  return { id, title } as unknown as NoteSummaryDto
}

beforeEach(() => {
  localStorage.clear()
  mocks.notes = [summary("n1", "Cranial nerves")]
  mocks.bodyKeys = []
  usePeekStore.setState({ ...initial, item: null, nonce: 0 })

  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)

  trigger = document.createElement("button")
  document.body.append(trigger)

  editor = document.createElement("div")
  editor.setAttribute("contenteditable", "true")
  editor.tabIndex = 0
  document.body.append(editor)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  trigger.remove()
  editor.remove()
})

describe("the panel", () => {
  it("renders nothing while it is closed", () => {
    render()
    expect(panel()).toBeNull()
  })

  it("announces itself as a complementary region with a label", () => {
    usePeekStore.setState({ item: NOTE })
    render()

    expect(panel()?.getAttribute("aria-label")).toBe("PeekLabel")
    expect(panel()?.dataset.peek).toBe("overlay")
  })

  it("moves focus in on open and back to the trigger on close", () => {
    render()
    trigger.focus()

    act(() => usePeekStore.getState().openPeek(NOTE))
    expect(document.activeElement).toBe(panel())

    act(() => usePeekStore.getState().closePeek())
    expect(document.activeElement).toBe(trigger)
  })

  it("names the separator and carries the width range it can be dragged through", () => {
    usePeekStore.setState({ item: NOTE, width: 520 })
    render()

    expect(separator().getAttribute("aria-label")).toBe("PeekResize")
    expect(separator().getAttribute("aria-valuenow")).toBe("520")
    expect(separator().getAttribute("aria-valuemin")).toBe("400")
    expect(separator().getAttribute("aria-valuemax")).toBe("760")
  })
})

describe("resizing", () => {
  it("widens on ArrowLeft and narrows on ArrowRight", () => {
    usePeekStore.setState({ item: NOTE, width: 520 })
    render()

    pressKey(separator(), "ArrowLeft")
    expect(usePeekStore.getState().width).toBe(536)

    pressKey(separator(), "ArrowRight")
    expect(usePeekStore.getState().width).toBe(520)
  })

  it("stops at the end of the range rather than past it", () => {
    usePeekStore.setState({ item: NOTE, width: PEEK_MAX_WIDTH })
    render()

    pressKey(separator(), "ArrowLeft")
    expect(usePeekStore.getState().width).toBe(PEEK_MAX_WIDTH)
  })

  it("goes back to the default width on a double click", () => {
    usePeekStore.setState({ item: NOTE, width: 700 })
    render()

    act(() => separator().dispatchEvent(new MouseEvent("dblclick", { bubbles: true })))
    expect(usePeekStore.getState().width).toBe(PEEK_DEFAULT_WIDTH)
  })
})

describe("the header", () => {
  const label = (name: string) => container.querySelector<HTMLElement>(`header [aria-label='${name}']`)

  it("holds fold, open full, dock and close, and nothing else", () => {
    usePeekStore.setState({ item: NOTE })
    render()

    const names = [...container.querySelectorAll("header button")].map((b) => b.getAttribute("aria-label"))
    expect(names).toEqual(["PeekFold", "PeekOpenFull", "PeekDock", "Close"])
  })

  it("docks and floats with the one button, which reads as pressed while docked", () => {
    usePeekStore.setState({ item: NOTE, placement: "overlay" })
    render()
    expect(label("PeekDock")?.getAttribute("aria-pressed")).toBe("false")

    act(() => label("PeekDock")!.click())
    expect(usePeekStore.getState().placement).toBe("docked")
    expect(panel()?.dataset.peek).toBe("docked")
    expect(label("PeekFloat")?.getAttribute("aria-pressed")).toBe("true")

    act(() => label("PeekFloat")!.click())
    expect(usePeekStore.getState().placement).toBe("overlay")
  })

  it("folds from the first button", () => {
    usePeekStore.setState({ item: NOTE })
    render()

    act(() => label("PeekFold")!.click())
    expect(usePeekStore.getState().collapsed).toBe(true)
  })
})

describe("folding", () => {
  it("leaves a tab that names the note and shows the peek again on click", () => {
    usePeekStore.setState({ item: NOTE, collapsed: true })
    render()

    expect(foldLabel()).toContain("Cranial nerves")
    expect(panel()?.classList.contains("hidden")).toBe(true)

    act(() => container.querySelector<HTMLElement>("[aria-label^='PeekExpand']")!.click())
    expect(usePeekStore.getState().collapsed).toBe(false)
  })

  it("leaves a strip when the fold look is strip, and a click anywhere on it shows the peek", () => {
    localStorage.setItem("mnemo.peek.foldLook", "strip")
    usePeekStore.setState({ item: NOTE, collapsed: true })
    render()

    expect(panel()?.classList.contains("hidden")).toBe(false)
    expect(panel()?.style.width).toBe("44px")

    act(() => container.querySelector<HTMLElement>("aside > div.absolute")!.click())
    expect(usePeekStore.getState().collapsed).toBe(false)
  })

  it("closes from the strip without showing the peek first", () => {
    localStorage.setItem("mnemo.peek.foldLook", "strip")
    usePeekStore.setState({ item: NOTE, collapsed: true })
    render()

    act(() => container.querySelector<HTMLElement>("aside [aria-label='Close']")!.click())
    expect(usePeekStore.getState().item).toBeNull()
  })
})

describe("focus on fold and show", () => {
  it("moves focus to the edge tab on fold and back to the panel on show", () => {
    usePeekStore.setState({ item: NOTE })
    render()
    act(() => panel()!.focus())

    act(() => usePeekStore.getState().toggleCollapsed())
    const tab = container.querySelector<HTMLElement>("[data-peek-fold]")
    expect(tab).not.toBeNull()
    expect(document.activeElement).toBe(tab)

    act(() => usePeekStore.getState().toggleCollapsed())
    expect(document.activeElement).toBe(panel())
  })

  it("moves focus to the strip's show button when the fold look is strip", () => {
    localStorage.setItem("mnemo.peek.foldLook", "strip")
    usePeekStore.setState({ item: NOTE })
    render()

    act(() => usePeekStore.getState().toggleCollapsed())
    expect(document.activeElement).toBe(container.querySelector("aside [data-peek-fold]"))
  })
})

describe("the divider", () => {
  it("drops its drag accent on pointercancel", () => {
    usePeekStore.setState({ item: NOTE })
    render()
    const line = () => separator().firstElementChild as HTMLElement

    act(() => separator().dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 900 })))
    expect(line().className).toContain("opacity-100")

    act(() => window.dispatchEvent(new Event("pointercancel")))
    expect(line().className).not.toMatch(/(^| )opacity-100/)
  })
})

describe("the floating card width", () => {
  it("fits inside the row with its gaps, so it never spills past the edge", () => {
    container.getBoundingClientRect = () => ({ width: 600 }) as DOMRect
    usePeekStore.setState({ item: NOTE, width: 760, placement: "overlay" })
    render()

    expect(panel()?.style.width).toBe("488px")
    expect(container.style.getPropertyValue("--peek-bar-inset")).toBe("504px")
  })
})

describe("the page bar inset", () => {
  it("is the card width plus its gaps while floating and zero while docked or folded to a tab", () => {
    usePeekStore.setState({ item: NOTE, width: 520, placement: "overlay" })
    render()
    expect(container.style.getPropertyValue("--peek-bar-inset")).toBe("536px")

    act(() => usePeekStore.getState().toggleCollapsed())
    expect(container.style.getPropertyValue("--peek-bar-inset")).toBe("0px")

    act(() => usePeekStore.getState().toggleCollapsed())
    act(() => usePeekStore.getState().setPlacement("docked"))
    expect(container.style.getPropertyValue("--peek-bar-inset")).toBe("0px")
  })
})

describe("an item that changes underneath the reader", () => {
  it("retitles the fold tab when the note is renamed", () => {
    usePeekStore.setState({ item: NOTE, collapsed: true })
    render()
    expect(foldLabel()).toContain("Cranial nerves")

    mocks.notes = [summary("n1", "Cranial nerves, revised")]
    rerender()
    expect(foldLabel()).toContain("Cranial nerves, revised")
  })

  it("closes when the note leaves the library, which is what the trash does to it", () => {
    usePeekStore.setState({ item: NOTE })
    render()
    expect(panel()).not.toBeNull()

    mocks.notes = []
    mocks.updatedAt += 1
    rerender()

    expect(usePeekStore.getState().item).toBeNull()
    expect(panel()).toBeNull()
  })
})

describe("escape", () => {
  it("closes a floating peek when focus is in the panel", () => {
    usePeekStore.setState({ item: NOTE })
    render()
    act(() => panel()!.focus())

    pressEscape(panel()!)
    expect(usePeekStore.getState().item).toBeNull()
  })

  // The one press ProseMirror leaves unhandled: a caret in prose, nothing selected, find
  // closed. Without the focus guard the panel takes it and the writer loses their Escape.
  it("leaves the key alone when the caret is in the main editor", () => {
    usePeekStore.setState({ item: NOTE })
    render()
    act(() => editor.focus())

    pressEscape(editor)
    expect(usePeekStore.getState().item).toEqual(NOTE)
  })

  it("leaves the key alone once something ahead of it has answered", () => {
    usePeekStore.setState({ item: NOTE })
    render()
    act(() => panel()!.focus())

    pressEscape(panel()!, true)
    expect(usePeekStore.getState().item).toEqual(NOTE)
  })

  it("closes a floating peek with focus elsewhere on the page", () => {
    usePeekStore.setState({ item: NOTE })
    render()
    act(() => trigger.focus())

    pressEscape(trigger)
    expect(usePeekStore.getState().item).toBeNull()
  })

  it("closes a docked peek only while focus is inside it", () => {
    usePeekStore.setState({ item: NOTE, placement: "docked" })
    render()
    act(() => trigger.focus())

    pressEscape(trigger)
    expect(usePeekStore.getState().item).toEqual(NOTE)

    act(() => panel()!.focus())
    pressEscape(panel()!)
    expect(usePeekStore.getState().item).toBeNull()
  })

  it("does not close a folded peek", () => {
    usePeekStore.setState({ item: NOTE, collapsed: true })
    render()

    pressEscape(document.body)
    expect(usePeekStore.getState().item).toEqual(NOTE)
  })

  // A field holding a draft in component state would lose it if the panel closed here.
  it("leaves the key alone for a field inside the panel", () => {
    usePeekStore.setState({ item: NOTE })
    render()

    const composer = document.createElement("textarea")
    panel()!.append(composer)
    act(() => composer.focus())

    pressEscape(composer)
    expect(usePeekStore.getState().item).toEqual(NOTE)
  })
})

describe("focus on the way out", () => {
  it("hands focus back to the trigger when the panel still holds it", () => {
    render()
    trigger.focus()
    act(() => usePeekStore.getState().openPeek(NOTE))
    expect(document.activeElement).toBe(panel())

    act(() => usePeekStore.getState().closePeek())
    expect(document.activeElement).toBe(trigger)
  })

  // The peek closes itself when its item 404s, leaves the library, or is promoted to the
  // canvas. None of those may pull the caret out of whatever the reader moved on to.
  it("leaves focus where it is when the reader has moved to the main editor", () => {
    render()
    trigger.focus()
    act(() => usePeekStore.getState().openPeek(NOTE))

    act(() => editor.focus())
    expect(document.activeElement).toBe(editor)

    mocks.notes = []
    mocks.updatedAt += 1
    rerender()

    expect(usePeekStore.getState().item).toBeNull()
    expect(document.activeElement).toBe(editor)
  })
})
