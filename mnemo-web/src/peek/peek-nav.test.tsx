// @vitest-environment jsdom

/** Walking back through links followed inside the peek, and the dock giving way in a narrow window. */

import { StrictMode, act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SidePeek } from "./SidePeek"
import { PEEK_BACK_LIMIT, dockedTooNarrow, escapeClosesPeek, usePeekStore } from "./store"

vi.mock("@/notes/api", () => ({
  useNotesQuery: () => ({
    data: [
      { id: "a", title: "Alpha" },
      { id: "b", title: "Beta" },
    ],
    isSuccess: true,
    dataUpdatedAt: 1,
    refetch: () => Promise.resolve(),
  }),
}))

vi.mock("./PeekBody", () => ({ PeekBody: () => <div data-testid="peek-body" /> }))
vi.mock("@/mindmap/api", () => ({ useMindmap: () => ({ data: undefined }) }))
vi.mock("@/flashcards/deck/api", () => ({
  deckQueryOptions: () => ({ queryKey: ["deck"], queryFn: () => null }),
}))
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: undefined }) }))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<number, string>) =>
    params ? `${key}:${params[0]}` : key,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const A = { kind: "note", id: "a" } as const
const B = { kind: "note", id: "b" } as const

let container: HTMLElement
let root: Root
const initial = usePeekStore.getState()

function panel(): HTMLElement {
  return container.querySelector<HTMLElement>("[role='complementary']")!
}

function backButton(): HTMLElement | null {
  return container.querySelector<HTMLElement>("[aria-label='Back']")
}

function earlierCrumb(): HTMLElement | null {
  const buttons = container.querySelectorAll<HTMLElement>("header button")
  return [...buttons].find((button) => button.textContent === "Alpha") ?? null
}

function headerText(): string {
  return container.querySelector("header")?.textContent ?? ""
}

function altLeft(target: EventTarget): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, bubbles: true, cancelable: true })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

beforeEach(() => {
  localStorage.clear()
  usePeekStore.setState({ ...initial, item: null, nonce: 0, back: [], title: "" })
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("the back stack", () => {
  it("starts empty when the peek is opened from outside", () => {
    usePeekStore.getState().openPeek(A)
    usePeekStore.getState().replacePeek(B)
    usePeekStore.getState().openPeek(A)
    expect(usePeekStore.getState().back).toEqual([])
  })

  it("keeps the item a link replaced, and goes back to it", () => {
    usePeekStore.getState().openPeek(A)
    usePeekStore.getState().setTitle("Alpha")
    usePeekStore.getState().replacePeek(B)
    expect(usePeekStore.getState().back).toEqual([{ item: A, title: "Alpha" }])

    usePeekStore.getState().goBack()
    expect(usePeekStore.getState().item).toEqual(A)
    expect(usePeekStore.getState().back).toEqual([])
  })

  it("ignores a link to what is already showing", () => {
    usePeekStore.getState().openPeek(A)
    usePeekStore.getState().replacePeek(A)
    expect(usePeekStore.getState().back).toEqual([])
  })

  it("stores any kind of item and caps its length", () => {
    const card = {
      kind: "card",
      id: "c1",
      deckId: "d",
      deckName: "Deck",
      view: {} as never,
    } as const
    usePeekStore.getState().openPeek(card)
    for (let i = 0; i < PEEK_BACK_LIMIT + 5; i++) {
      usePeekStore.getState().replacePeek({ kind: "note", id: `n${String(i)}` })
    }
    const { back } = usePeekStore.getState()
    expect(back).toHaveLength(PEEK_BACK_LIMIT)
    expect(back[back.length - 1]?.item).toEqual({ kind: "note", id: `n${String(PEEK_BACK_LIMIT + 3)}` })
  })

  it("is dropped when the peek closes", () => {
    usePeekStore.getState().openPeek(A)
    usePeekStore.getState().replacePeek(B)
    usePeekStore.getState().closePeek()
    expect(usePeekStore.getState().back).toEqual([])
  })
})

describe("going back in the panel", () => {
  it("shows the arrow and where it came from only when there is somewhere to go", () => {
    usePeekStore.getState().openPeek(A)
    act(() => root.render(<StrictMode><SidePeek /></StrictMode>))
    expect(backButton()).toBeNull()

    act(() => usePeekStore.getState().replacePeek(B))
    expect(backButton()).not.toBeNull()
    expect(earlierCrumb()?.textContent).toBe("Alpha")
    expect(headerText()).toContain("Beta")

    act(() => backButton()!.click())
    expect(usePeekStore.getState().item).toEqual(A)
    expect(backButton()).toBeNull()
  })

  it("names the page in the bar and goes back from the earlier crumb", () => {
    usePeekStore.getState().openPeek(A)
    act(() => root.render(<StrictMode><SidePeek /></StrictMode>))
    expect(headerText()).toContain("Alpha")
    expect(earlierCrumb()).toBeNull()

    act(() => usePeekStore.getState().replacePeek(B))
    expect(earlierCrumb()?.getAttribute("aria-hidden")).toBe("true")
    expect(earlierCrumb()?.tabIndex).toBe(-1)
    expect(container.querySelector("header [aria-current='page']")?.textContent).toContain("Beta")

    act(() => earlierCrumb()!.click())
    expect(usePeekStore.getState().item).toEqual(A)
    expect(headerText()).not.toContain("Beta")
    expect(earlierCrumb()).toBeNull()
  })

  it("stores no placeholder for a page left while it loads and names it generically", () => {
    usePeekStore.getState().openPeek({ kind: "deck", id: "d1" })
    act(() => root.render(<StrictMode><SidePeek /></StrictMode>))
    act(() => usePeekStore.getState().replacePeek(B))

    expect(usePeekStore.getState().back[0]?.title).toBe("")
    const crumb = [...container.querySelectorAll("header button")].find((b) => b.textContent === "Untitled")
    expect(crumb).toBeDefined()
  })

  it("goes back on Alt+Left from inside the panel and leaves the key alone with nothing behind", () => {
    usePeekStore.getState().openPeek(A)
    act(() => root.render(<StrictMode><SidePeek /></StrictMode>))
    expect(altLeft(panel()).defaultPrevented).toBe(false)

    act(() => usePeekStore.getState().replacePeek(B))
    expect(altLeft(panel()).defaultPrevented).toBe(true)
    expect(usePeekStore.getState().item).toEqual(A)
  })
})

describe("a narrow window", () => {
  function mount(rowWidth: number, placement: "docked" | "overlay"): void {
    container.getBoundingClientRect = () => ({ width: rowWidth }) as DOMRect
    usePeekStore.setState({ item: A, width: 520, placement })
    act(() => root.render(<StrictMode><SidePeek /></StrictMode>))
  }

  it("decides from the room the page column would have left", () => {
    expect(dockedTooNarrow(0, 520)).toBe(false)
    expect(dockedTooNarrow(1000, 520)).toBe(false)
    expect(dockedTooNarrow(999, 520)).toBe(true)
  })

  it("floats a docked peek without changing the stored placement", () => {
    mount(900, "docked")
    expect(panel().dataset.peek).toBe("overlay")
    expect(usePeekStore.getState().placement).toBe("docked")
  })

  it("hides the dock button, which could change nothing visible, while the dock is forced to float", () => {
    mount(900, "docked")
    expect(container.querySelector("[aria-label='PeekDock']")).toBeNull()
    expect(container.querySelector("[aria-label='PeekFloat']")).toBeNull()
  })

  it("shows the dock button on a floating card the reader chose", () => {
    mount(900, "overlay")
    expect(container.querySelector("[aria-label='PeekDock']")).not.toBeNull()
  })

  it("keeps a forced floating card floating while it is dragged narrower, then settles", () => {
    mount(900, "docked")
    const separator = container.querySelector<HTMLElement>("[role='separator']")!
    act(() => {
      separator.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }))
    })

    act(() => usePeekStore.getState().setWidth(400))
    expect(panel().dataset.peek).toBe("overlay")

    act(() => {
      window.dispatchEvent(new MouseEvent("pointerup"))
    })
    expect(panel().dataset.peek).toBe("docked")
  })

  it("keeps a docked peek docked while it is dragged wider, then floats it", () => {
    mount(1100, "docked")
    const separator = container.querySelector<HTMLElement>("[role='separator']")!
    act(() => {
      separator.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true }))
    })

    act(() => usePeekStore.getState().setWidth(700))
    expect(panel().dataset.peek).toBe("docked")

    act(() => {
      window.dispatchEvent(new MouseEvent("pointerup"))
    })
    expect(panel().dataset.peek).toBe("overlay")
  })

  it("keeps the dock when the page column fits", () => {
    mount(1200, "docked")
    expect(panel().dataset.peek).toBe("docked")
    expect(container.querySelector("[aria-label='PeekFloat']")).not.toBeNull()
  })

  it("closes on Escape the way a floating card does", () => {
    mount(900, "docked")
    expect(escapeClosesPeek(false, true)).toBe(true)
    expect(escapeClosesPeek(false)).toBe(false)
  })
})
