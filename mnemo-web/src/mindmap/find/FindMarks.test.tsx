// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it } from "vitest"

import { cameraSignal } from "../canvas/camera-signal"
import type { CanvasRuntime } from "../canvas/runtime"
import { FindMarks } from "./FindMarks"
import type { MindmapFind } from "./useMindmapFind"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
let pan = 0

const runtime = {
  current: {
    viewport: () => ({ x: 0, y: 0, zoom: 2 }),
    index: () => ({ boxOf: (id: string) => (id === "gone" ? undefined : { x: 10, y: 20, width: 30, height: 10 }) }),
    toPane: (point: { x: number; y: number }) => ({ x: point.x * 2 + pan, y: point.y * 2 }),
  } as unknown as CanvasRuntime,
}

function find(over: Partial<MindmapFind> = {}): MindmapFind {
  return {
    open: true,
    settled: true,
    hits: ["a", "b", "gone"],
    currentId: "b",
    ...over,
  } as MindmapFind
}

function show(over: Partial<MindmapFind> = {}) {
  const pane = { current: { clientWidth: 800, clientHeight: 600 } as HTMLElement }
  act(() => root.render(<FindMarks find={find(over)} runtime={runtime} pane={pane} scene={null} />))
}

beforeEach(() => {
  pan = 0
  container = document.createElement("div")
  root = createRoot(container)
})
afterEach(() => act(() => root.unmount()))

it("rings every match the scene holds and the current one hardest", () => {
  show()
  const rects = container.querySelectorAll("rect")
  // Two matches, and a third rect for the current one's halo. The match with no box is skipped.
  expect(rects).toHaveLength(3)
})

it("veils the rest of the map with a cut-out per match", () => {
  show()
  const veil = container.querySelector("path")!
  expect(veil.getAttribute("fill-rule")).toBe("evenodd")
  expect(veil.getAttribute("d")!.match(/z/gi)).toHaveLength(3)
})

it("draws nothing when closed or with no matches", () => {
  show({ open: false })
  expect(container.innerHTML).toBe("")
  show({ hits: [] })
  expect(container.innerHTML).toBe("")
})

it("draws nothing while the matches answer an older query", () => {
  show({ settled: false })
  expect(container.innerHTML).toBe("")
})

it("follows the camera", () => {
  show()
  const before = container.querySelector("rect")!.getAttribute("x")
  pan = 50
  act(() => cameraSignal.emit())
  expect(container.querySelector("rect")!.getAttribute("x")).not.toBe(before)
})
