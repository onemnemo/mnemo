// @vitest-environment jsdom

import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { installControllableResizeObserver, type ResizeObserverController } from "@/test/setup"

import { useBoardWidth } from "./useBoardWidth"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let resizeObserver: ResizeObserverController
let container: HTMLElement
let root: Root
let reported: number[]

function Probe(): ReactNode {
  const { ref, columnCount } = useBoardWidth<HTMLDivElement>()
  reported.push(columnCount)
  return <div ref={ref} />
}

function resizeTo(width: number): void {
  act(() => {
    resizeObserver.trigger(width)
  })
}

beforeEach(() => {
  reported = []
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)

  resizeObserver = installControllableResizeObserver()
})

function mount(): void {
  act(() => root.render(<Probe />))
}

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

const latest = () => reported[reported.length - 1]

// jsdom lays nothing out. clientWidth is 0 unless a test sets it.
function withClientWidth(width: number, body: () => void): void {
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth")
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => width })
  try {
    body()
  } finally {
    if (original === undefined) delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
    else Object.defineProperty(HTMLElement.prototype, "clientWidth", original)
  }
}

describe("useBoardWidth", () => {
  it("starts at the widest bucket, so an unmeasured board does not paint stacked", () => {
    mount()
    expect(latest()).toBe(4)
  })

  it("corrects the bucket from the element itself, without waiting for an observer callback", () => {
    withClientWidth(600, mount)

    expect(resizeObserver.observedCount).toBe(1)
    expect(latest()).toBe(2)
  })

  it.each([
    [720, 4],
    [719, 2],
    [420, 2],
    [419, 1],
    [320, 1],
  ])("reports %ipx as %i columns", (width, columns) => {
    mount()
    resizeTo(width)
    expect(latest()).toBe(columns)
  })

  it("does not re-render while the width moves inside one bucket", () => {
    mount()
    resizeTo(900)
    const renders = reported.length

    resizeTo(1100)
    resizeTo(800)
    resizeTo(720)

    expect(reported.length).toBe(renders)
    expect(latest()).toBe(4)
  })

  it("holds the last bucket when the board reports no width at all", () => {
    mount()
    resizeTo(600)
    resizeTo(0)

    expect(latest()).toBe(2)
  })
})
