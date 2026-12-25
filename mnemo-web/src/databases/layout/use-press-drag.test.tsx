// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { TOUCH_HOLD_MS } from "./touch-hold"
import { usePressDrag } from "./use-press-drag"

const handlers = { onMove: vi.fn(), onFrame: vi.fn(), onEnd: vi.fn() }
let host: HTMLElement
let root: Root

function Handle() {
  const follow = usePressDrag()
  return <button onPointerDown={(event) => follow(event, handlers)} />
}

const fire = (target: EventTarget, type: string, pointerId: number, x: number) =>
  act(() => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, pointerType: "touch", clientX: x, clientY: 0, buttons: 1 }))
  })

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  host = document.body.appendChild(document.createElement("div"))
  root = createRoot(host)
  act(() => root.render(<Handle />))

  fire(host.firstElementChild!, "pointerdown", 1, 0)
  vi.advanceTimersByTime(TOUCH_HOLD_MS)
  fire(window, "pointermove", 1, 50)
  expect(handlers.onMove).toHaveBeenLastCalledWith({ x: 50, y: 0 })
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

it("follows only the finger that started the drag", () => {
  fire(window, "pointermove", 2, 400)
  fire(window, "pointerup", 2, 400)
  fire(window, "pointercancel", 3, 400)
  expect(handlers.onMove).toHaveBeenCalledTimes(1)
  expect(handlers.onEnd).not.toHaveBeenCalled()

  fire(window, "pointerup", 1, 50)
  expect(handlers.onEnd).toHaveBeenCalledExactlyOnceWith("drop", { x: 50, y: 0 })
})

it("goes on with a drag when another finger presses a second row", () => {
  fire(host.firstElementChild!, "pointerdown", 2, 0)

  expect(handlers.onEnd).not.toHaveBeenCalled()
})
