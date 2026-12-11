// @vitest-environment jsdom

import { act, useRef } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { emptyModel, modelOf } from "./model"
import { useTabScroll, type ScrollAnchors } from "./scroll"
import { recallAnchor, recallScroll, rememberScroll, resetScrollMemory } from "./scroll-memory"
import { tabs, useTabs } from "./store"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let limit = 10_000
let host: HTMLDivElement
let root: Root
let scroller: HTMLElement
let anchors: ScrollAnchors | null = null

function install(element: HTMLElement): void {
  let top = 0
  Object.defineProperty(element, "scrollTop", {
    configurable: true,
    get: () => top,
    set: (value: number) => {
      top = Math.max(0, Math.min(value, limit))
      queueMicrotask(() => element.dispatchEvent(new Event("scroll")))
    },
  })
}

function Scroller() {
  const ref = useRef<HTMLElement>(scroller)
  const anchorRef = useRef<ScrollAnchors | null>(anchors)
  useTabScroll(ref, anchorRef)
  return null
}

const frames = (count = 4) =>
  act(async () => {
    for (let i = 0; i < count; i += 1) await new Promise((resolve) => setTimeout(resolve, 20))
  })

async function scrollTo(top: number): Promise<void> {
  scroller.scrollTop = top
  await frames(1)
}

async function showHash(hash: string): Promise<void> {
  window.location.replace(hash)
  await frames(2)
}

const keyOf = (index: number) => useTabs.getState().tabs[index].key

function start(routes: string[], hash: string): void {
  window.location.replace(hash)
  useTabs.setState({ ...modelOf(routes, 0), ready: true })
  act(() => root.render(<Scroller />))
}

beforeEach(() => {
  limit = 10_000
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  scroller = document.createElement("div")
  document.body.append(scroller)
  install(scroller)
  resetScrollMemory()
  anchors = null
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  scroller.remove()
  useTabs.setState({ ...emptyModel(), ready: false })
  window.location.replace("#")
})

describe("useTabScroll", () => {
  it("remembers where the reader scrolled for the tab and page it is on", async () => {
    start(["notes/a", "notes/b"], "#/notes/a")
    await scrollTo(420)

    expect(recallScroll(`${keyOf(0)}|notes/a`)).toBe(420)
  })

  it("forgets a page that is scrolled back to the top", async () => {
    start(["notes/a"], "#/notes/a")
    await scrollTo(420)
    await scrollTo(0)

    expect(recallScroll(`${keyOf(0)}|notes/a`)).toBe(0)
  })

  it("waits for a page that is still filling in, then reaches the remembered position", async () => {
    limit = 100
    useTabs.setState({ ...modelOf(["notes/a"], 0), ready: true })
    rememberScroll(`${keyOf(0)}|notes/a`, 500)
    window.location.replace("#/notes/a")
    act(() => root.render(<Scroller />))
    await frames(3)
    expect(scroller.scrollTop).toBe(100)

    limit = 800
    await frames(4)
    expect(scroller.scrollTop).toBe(500)
  })

  it("stops waiting once the reader scrolls, and remembers where they went", async () => {
    limit = 100
    useTabs.setState({ ...modelOf(["notes/a"], 0), ready: true })
    rememberScroll(`${keyOf(0)}|notes/a`, 500)
    window.location.replace("#/notes/a")
    act(() => root.render(<Scroller />))
    await frames(2)

    scroller.dispatchEvent(new Event("wheel"))
    scroller.scrollTop = 40
    await frames(1)
    limit = 800
    await frames(4)

    expect(scroller.scrollTop).toBe(40)
    expect(recallScroll(`${keyOf(0)}|notes/a`)).toBe(40)
  })

  it("keeps restoring when the browser moves the position while the page grows", async () => {
    limit = 100
    useTabs.setState({ ...modelOf(["notes/a"], 0), ready: true })
    rememberScroll(`${keyOf(0)}|notes/a`, 500)
    window.location.replace("#/notes/a")
    act(() => root.render(<Scroller />))
    await frames(2)

    limit = 300
    scroller.scrollTop = 93
    await frames(1)
    limit = 800
    await frames(4)

    expect(scroller.scrollTop).toBe(500)
  })

  it("stops restoring when something outside the scroller moves the page", async () => {
    limit = 100
    useTabs.setState({ ...modelOf(["notes/a"], 0), ready: true })
    rememberScroll(`${keyOf(0)}|notes/a`, 500)
    window.location.replace("#/notes/a")
    act(() => root.render(<Scroller />))
    await frames(2)

    limit = 300
    scroller.scrollTop = 260
    await frames(1)
    limit = 800
    await frames(4)

    expect(scroller.scrollTop).toBe(260)
    expect(recallScroll(`${keyOf(0)}|notes/a`)).toBe(260)
  })

  it("stops restoring on reader input anywhere in the window", async () => {
    limit = 100
    useTabs.setState({ ...modelOf(["notes/a"], 0), ready: true })
    rememberScroll(`${keyOf(0)}|notes/a`, 500)
    window.location.replace("#/notes/a")
    act(() => root.render(<Scroller />))
    await frames(2)

    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }))
    limit = 800
    await frames(4)

    expect(scroller.scrollTop).toBe(100)
  })

  it("keeps two tabs on the same note apart when the page component stays mounted", async () => {
    start(["notes/a", "notes/a"], "#/notes/a")
    await scrollTo(300)

    act(() => tabs.activate(keyOf(1)))
    await frames(2)
    expect(recallScroll(`${keyOf(0)}|notes/a`)).toBe(300)
    expect(scroller.scrollTop).toBe(0)

    await scrollTo(90)
    expect(recallScroll(`${keyOf(1)}|notes/a`)).toBe(90)
    expect(recallScroll(`${keyOf(0)}|notes/a`)).toBe(300)

    act(() => tabs.activate(keyOf(0)))
    await frames(3)
    expect(scroller.scrollTop).toBe(300)
  })

  it("keeps a position under the page it was on when the next page arrives a moment later", async () => {
    start(["flashcard-deck/a", "flashcard-deck/b"], "#/flashcard-deck/a")
    await scrollTo(200)

    act(() => tabs.activate(keyOf(1)))
    await frames(1)
    await showHash("#/flashcard-deck/b")
    expect(recallScroll(`${keyOf(0)}|flashcard-deck/a`)).toBe(200)
    expect(scroller.scrollTop).toBe(0)

    await scrollTo(90)
    act(() => tabs.activate(keyOf(0)))
    await frames(1)
    await showHash("#/flashcard-deck/a")
    await frames(3)

    expect(recallScroll(`${keyOf(1)}|flashcard-deck/b`)).toBe(90)
    expect(scroller.scrollTop).toBe(200)
  })

  it("keeps a long page's position when the next page is shorter and clamps the scroller in the same commit", async () => {
    start(["flashcard-deck/a", "flashcard-deck/b"], "#/flashcard-deck/a")
    await scrollTo(600)
    const stored = recallScroll(`${keyOf(0)}|flashcard-deck/a`)
    expect(stored).toBe(600)

    act(() => {
      limit = 0
      scroller.scrollTop = 0
      window.location.replace("#/flashcard-deck/b")
      tabs.activate(keyOf(1))
    })
    await frames(3)

    expect(recallScroll(`${keyOf(0)}|flashcard-deck/a`)).toBe(600)
  })

  it("keeps a position when one tab moves from a long page to a shorter one", async () => {
    start(["flashcard-deck/a"], "#/flashcard-deck/a")
    await scrollTo(600)

    act(() => {
      limit = 0
      scroller.scrollTop = 0
      window.location.replace("#/flashcard-deck/b")
      tabs.visit("flashcard-deck/b")
    })
    await frames(3)

    expect(recallScroll(`${keyOf(0)}|flashcard-deck/a`)).toBe(600)
  })

  it("forgets what a closed tab remembered", async () => {
    start(["notes/a", "notes/b"], "#/notes/a")
    await scrollTo(300)
    const key = keyOf(0)

    act(() => tabs.close(key))

    expect(recallScroll(`${key}|notes/a`)).toBe(0)
  })

  it("records the block under the top edge with the position", async () => {
    anchors = { capture: () => ({ sid: "abc", offset: 12 }), locate: () => null }
    start(["notes/a"], "#/notes/a")
    await scrollTo(420)

    expect(recallAnchor(`${keyOf(0)}|notes/a`)).toEqual({ sid: "abc", offset: 12 })
  })

  it("restores to the place the block is now, not to the pixel that was saved", async () => {
    anchors = { capture: () => null, locate: (anchor) => (anchor.sid === "abc" ? 640 : null) }
    useTabs.setState({ ...modelOf(["notes/a"], 0), ready: true })
    rememberScroll(`${keyOf(0)}|notes/a`, 500, { sid: "abc", offset: 12 })
    window.location.replace("#/notes/a")
    act(() => root.render(<Scroller />))
    await frames(3)

    expect(scroller.scrollTop).toBe(640)
  })

  it("falls back to the saved pixel when the block cannot be placed", async () => {
    anchors = { capture: () => null, locate: () => null }
    useTabs.setState({ ...modelOf(["notes/a"], 0), ready: true })
    rememberScroll(`${keyOf(0)}|notes/a`, 500, { sid: "gone", offset: 0 })
    window.location.replace("#/notes/a")
    act(() => root.render(<Scroller />))
    await frames(3)

    expect(scroller.scrollTop).toBe(500)
  })
})
