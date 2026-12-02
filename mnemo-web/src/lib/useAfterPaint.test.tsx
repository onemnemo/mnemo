// @vitest-environment jsdom

import { act, StrictMode, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useAfterPaint } from "./useAfterPaint"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
let seen: (string | null)[]
let frames: Map<number, FrameRequestCallback>
let nextFrame: number
let visibility: DocumentVisibilityState

function Probe({ value }: { value: string | null }): ReactNode {
  const result = useAfterPaint(value)
  seen.push(result)
  return <span>{result}</span>
}

function render(value: string | null): void {
  act(() =>
    root.render(
      <StrictMode>
        <Probe value={value} />
      </StrictMode>,
    ),
  )
}

// The browser paints, then runs the callbacks queued for the next frame, then idles.
function paintFrame(): void {
  const due = [...frames.values()]
  frames.clear()
  act(() => due.forEach((callback) => callback(performance.now())))
}

function shown(): string {
  return container.textContent ?? ""
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  seen = []
  frames = new Map()
  nextFrame = 1
  visibility = "visible"
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    const id = nextFrame++
    frames.set(id, callback)
    return id
  })
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id))
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility })
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, "visibilityState")
})

describe("useAfterPaint", () => {
  it("stays null while there is no value", () => {
    render(null)
    expect(shown()).toBe("")
    expect(frames.size).toBe(0)
  })

  it("holds a new value back until a frame has painted and the task after it has run", () => {
    render("view")
    expect(shown()).toBe("")

    paintFrame()
    expect(shown()).toBe("")

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(shown()).toBe("view")
  })

  it("does not release on a timer alone, however long the task before the frame ran", () => {
    render("view")

    act(() => {
      vi.advanceTimersByTime(500)
    })

    expect(shown()).toBe("")
  })

  it("lets go of the value at once when it goes back to null", () => {
    render("view")
    paintFrame()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(shown()).toBe("view")

    render(null)

    expect(shown()).toBe("")
    expect(seen.at(-1)).toBeNull()
  })

  it("holds a replacement value back as it does a first one", () => {
    render("a")
    paintFrame()
    act(() => {
      vi.advanceTimersByTime(1)
    })

    render("b")

    expect(shown()).toBe("")
    paintFrame()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(shown()).toBe("b")
  })

  it("releases after a short timer when the window is hidden and no frame will come", () => {
    visibility = "hidden"
    render("view")
    expect(shown()).toBe("")

    act(() => {
      vi.advanceTimersByTime(50)
    })

    expect(shown()).toBe("view")
  })

  it("releases when the window is hidden after the wait began", () => {
    render("view")

    visibility = "hidden"
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"))
      vi.advanceTimersByTime(50)
    })

    expect(shown()).toBe("view")
  })

  it("cancels its frame and timers when unmounted before the frame, with no update after", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
    render("view")
    expect(frames.size).toBe(1)

    act(() => root.unmount())
    root = createRoot(container)

    expect(frames.size).toBe(0)
    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  it("cancels the timer that follows the frame when unmounted between the two", () => {
    render("view")
    paintFrame()
    expect(vi.getTimerCount()).toBe(1)

    act(() => root.unmount())
    root = createRoot(container)

    expect(vi.getTimerCount()).toBe(0)
  })
})
