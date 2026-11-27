// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it } from "vitest"

import type { Scene } from "../model/scene"
import { useStarter } from "./useStarter"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
let latest: ReturnType<typeof useStarter>

const runtime = { current: null }
const pane = { current: null }

function Probe({ initial, count }: { initial: boolean; count: number | null }) {
  const scene = count === null ? null : ({ elements: Array.from({ length: count }) } as unknown as Scene)
  latest = useStarter(initial, scene, runtime, pane)
  return null
}

beforeEach(() => {
  container = document.createElement("div")
  root = createRoot(container)
})
afterEach(() => act(() => root.unmount()))

const show = (initial: boolean, count: number | null) => act(() => root.render(<Probe initial={initial} count={count} />))

it("is up for a new map and stays up while the map holds what it opened with", () => {
  show(true, null)
  show(true, 1)
  show(true, 1)
  expect(latest.open).toBe(true)
})

it("goes once a node is added", () => {
  show(true, 1)
  show(true, 2)
  expect(latest.open).toBe(false)
})

it("goes when asked to close", () => {
  show(true, 1)
  act(() => latest.close())
  expect(latest.open).toBe(false)
})

it("is never up for a map that was not just made", () => {
  show(false, 1)
  expect(latest.open).toBe(false)
})
