// @vitest-environment jsdom

import { act, useRef } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { useSidewaysSync } from "./use-sideways-sync"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root | null = null
let sync: ReturnType<typeof useSidewaysSync>

beforeEach(() => {
  host = document.createElement("div")
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  host.remove()
})

// jsdom does not keep scroll positions, so each strip gets a plain one.
function scrollable(element: HTMLElement | null) {
  if (!element || Object.prototype.hasOwnProperty.call(element, "scrollLeft")) return
  let left = 0
  Object.defineProperty(element, "scrollLeft", { get: () => left, set: (value: number) => (left = value) })
}

function Strips() {
  const head = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  sync = useSidewaysSync(head, body)
  return (
    <>
      <div ref={(element) => { scrollable(element); head.current = element }} data-strip="head" />
      <div ref={(element) => { scrollable(element); body.current = element }} data-strip="body" />
    </>
  )
}

const strip = (name: string) => host.querySelector<HTMLElement>(`[data-strip="${name}"]`)!

function mount() {
  root = createRoot(host)
  act(() => root!.render(<Strips />))
}

describe("useSidewaysSync", () => {
  it("moves the header with the body", () => {
    mount()
    strip("body").scrollLeft = 120
    sync.onBodyScroll({ currentTarget: strip("body") })
    expect(strip("head").scrollLeft).toBe(120)
  })

  it("does not pull the body back when the header reports a position the body has already left", () => {
    mount()
    const head = strip("head")
    const body = strip("body")
    body.scrollLeft = 100
    sync.onBodyScroll({ currentTarget: body })
    body.scrollLeft = 130
    sync.onBodyScroll({ currentTarget: body })
    // The header's events for 100 and 130 arrive late; it now reads 130, the last position written to it.
    sync.onHeadScroll({ currentTarget: head })
    expect(body.scrollLeft).toBe(130)
  })

  it("keeps the body at the drag position through a header event read between two body moves", () => {
    mount()
    const head = strip("head")
    const body = strip("body")
    body.scrollLeft = 100
    sync.onBodyScroll({ currentTarget: body })
    body.scrollLeft = 140
    sync.onHeadScroll({ currentTarget: head })
    expect(body.scrollLeft).toBe(140)
  })

  it("moves the body when focus scrolls the header on its own", () => {
    mount()
    const head = strip("head")
    const body = strip("body")
    head.scrollLeft = 300
    sync.onHeadScroll({ currentTarget: head })
    expect(body.scrollLeft).toBe(300)
  })
})
