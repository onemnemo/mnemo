// @vitest-environment jsdom

import { StrictMode, act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { AppEvent } from "./types"

interface StreamHandlers {
  onEvent: (event: AppEvent) => void
  onOpen?: () => void
  onClose?: () => void
}

const mocks = vi.hoisted(() => ({
  connectEventStream: vi.fn(),
  dispatchAppEvent: vi.fn(),
}))

vi.mock("./sse-client", () => ({ connectEventStream: mocks.connectEventStream }))
vi.mock("./dispatch", () => ({ dispatchAppEvent: mocks.dispatchAppEvent }))

import { EventStreamProvider } from "./EventStreamProvider"
import { useEventStreamStore } from "./store"

// React act refuses to run unless the environment declares itself a test one.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
let disposed: boolean

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  disposed = false
  mocks.connectEventStream.mockReset()
  mocks.connectEventStream.mockImplementation(() => vi.fn())
  mocks.dispatchAppEvent.mockReset()
  useEventStreamStore.setState({ status: "connecting" })
})

function dispose(): void {
  if (disposed) return
  disposed = true
  act(() => root.unmount())
}

afterEach(() => {
  dispose()
  container.remove()
})

function handlersFor(call: number): StreamHandlers {
  return mocks.connectEventStream.mock.calls[call]?.[0] as StreamHandlers
}

describe("EventStreamProvider", () => {
  it("opens one connection per effect invocation, discarding the first under StrictMode", () => {
    act(() => {
      root.render(
        <StrictMode>
          <EventStreamProvider>content</EventStreamProvider>
        </StrictMode>,
      )
    })

    expect(mocks.connectEventStream).toHaveBeenCalledTimes(2)
  })

  it("ignores status callbacks from the connection StrictMode already discarded", () => {
    act(() => {
      root.render(
        <StrictMode>
          <EventStreamProvider>content</EventStreamProvider>
        </StrictMode>,
      )
    })

    const discarded = handlersFor(0)
    const surviving = handlersFor(1)

    act(() => discarded.onOpen?.())
    expect(useEventStreamStore.getState().status).toBe("connecting")

    act(() => surviving.onOpen?.())
    expect(useEventStreamStore.getState().status).toBe("open")

    act(() => discarded.onClose?.())
    expect(useEventStreamStore.getState().status).toBe("open")

    act(() => surviving.onClose?.())
    expect(useEventStreamStore.getState().status).toBe("closed")
  })

  it("delivers an event only from the connection that is still current", () => {
    act(() => {
      root.render(
        <StrictMode>
          <EventStreamProvider>content</EventStreamProvider>
        </StrictMode>,
      )
    })

    const discarded = handlersFor(0)
    const surviving = handlersFor(1)

    act(() => discarded.onEvent({ type: "hello", data: null }))
    expect(mocks.dispatchAppEvent).not.toHaveBeenCalled()

    act(() => surviving.onEvent({ type: "hello", data: null }))
    expect(mocks.dispatchAppEvent).toHaveBeenCalledTimes(1)
    expect(mocks.dispatchAppEvent).toHaveBeenCalledWith({ type: "hello", data: null })
  })

  it("disposes both connections on unmount", () => {
    const disposers = [vi.fn(), vi.fn()]
    mocks.connectEventStream.mockImplementationOnce(() => disposers[0])
    mocks.connectEventStream.mockImplementationOnce(() => disposers[1])

    act(() => {
      root.render(
        <StrictMode>
          <EventStreamProvider>content</EventStreamProvider>
        </StrictMode>,
      )
    })

    expect(disposers[0]).toHaveBeenCalledTimes(1)
    expect(disposers[1]).not.toHaveBeenCalled()

    dispose()
    expect(disposers[1]).toHaveBeenCalledTimes(1)
  })
})
