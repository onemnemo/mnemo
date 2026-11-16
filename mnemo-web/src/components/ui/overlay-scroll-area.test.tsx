// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { OVERLAY_SCROLLBAR_IDLE_MS, OverlayScrollArea } from "@/components/ui/overlay-scroll-area"

let host: HTMLElement
let root: Root

const fireEvent = {
  scroll: (el: Element) => act(() => void el.dispatchEvent(new Event("scroll"))),
  pointerEnter: (el: Element) => act(() => void el.dispatchEvent(new Event("pointerenter"))),
  pointerLeave: (el: Element) => act(() => void el.dispatchEvent(new Event("pointerleave"))),
}

function sizeElements(scrollHeight: number) {
  const proto = HTMLElement.prototype
  vi.spyOn(proto, "scrollHeight", "get").mockImplementation(() => scrollHeight)
  vi.spyOn(proto, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute("data-overlay-track") ? 392 : 400
  })
  vi.spyOn(proto, "offsetHeight", "get").mockImplementation(() => 100)
}

function mount(scrollHeight = 1000) {
  sizeElements(scrollHeight)
  act(() => {
    root.render(
      <OverlayScrollArea>
        <p>row</p>
      </OverlayScrollArea>,
    )
  })
  const viewport = host.querySelector<HTMLElement>("[data-overlay-viewport]")!
  const track = host.querySelector<HTMLElement>("[data-overlay-track]")!
  const thumb = host.querySelector<HTMLElement>("[data-overlay-thumb]")!
  viewport.scrollTop = 0
  return { viewport, track, thumb }
}

const pointer = (type: string, init: { clientY?: number; button?: number } = {}) => {
  const event = new Event(type, { bubbles: true }) as Event & { clientY: number; button: number; pointerId: number }
  event.clientY = init.clientY ?? 0
  event.button = init.button ?? 0
  event.pointerId = 1
  return event
}
const fire = (el: Element, event: Event) => act(() => void el.dispatchEvent(event))

describe("OverlayScrollArea", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    host = document.createElement("div")
    document.body.append(host)
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("shows the thumb while scrolling and hides it after the idle time", () => {
    const { viewport, track } = mount()
    expect(track.dataset.visible).toBe("false")

    viewport.scrollTop = 100
    fireEvent.scroll(viewport)
    expect(track.dataset.visible).toBe("true")

    act(() => void vi.advanceTimersByTime(OVERLAY_SCROLLBAR_IDLE_MS - 1))
    expect(track.dataset.visible).toBe("true")
    act(() => void vi.advanceTimersByTime(1))
    expect(track.dataset.visible).toBe("false")
  })

  it("restarts the idle time on every scroll", () => {
    const { viewport, track } = mount()
    fireEvent.scroll(viewport)
    act(() => void vi.advanceTimersByTime(600))
    fireEvent.scroll(viewport)
    act(() => void vi.advanceTimersByTime(600))
    expect(track.dataset.visible).toBe("true")
    act(() => void vi.advanceTimersByTime(OVERLAY_SCROLLBAR_IDLE_MS))
    expect(track.dataset.visible).toBe("false")
  })

  it("stays while the pointer is over it and goes after the pointer leaves", () => {
    const { track } = mount()
    fireEvent.pointerEnter(track)
    expect(track.dataset.visible).toBe("true")
    act(() => void vi.advanceTimersByTime(OVERLAY_SCROLLBAR_IDLE_MS * 3))
    expect(track.dataset.visible).toBe("true")
    fireEvent.pointerLeave(track)
    act(() => void vi.advanceTimersByTime(OVERLAY_SCROLLBAR_IDLE_MS))
    expect(track.dataset.visible).toBe("false")
  })

  it("never shows when the content fits", () => {
    const { viewport, track } = mount(400)
    fireEvent.scroll(viewport)
    expect(track.dataset.visible).toBe("false")
  })

  it("keeps the thumb while it is dragged past the idle time", () => {
    const { thumb, track } = mount()
    thumb.setPointerCapture = vi.fn()
    fire(thumb, pointer("pointerdown", { clientY: 10 }))
    act(() => void vi.advanceTimersByTime(OVERLAY_SCROLLBAR_IDLE_MS * 3))
    expect(track.dataset.visible).toBe("true")
    expect(track.dataset.dragging).toBe("true")
    fire(thumb, pointer("pointerup"))
    expect(track.dataset.dragging).toBeUndefined()
    act(() => void vi.advanceTimersByTime(OVERLAY_SCROLLBAR_IDLE_MS))
    expect(track.dataset.visible).toBe("false")
  })

  it.each(["pointercancel", "lostpointercapture"])("ends a drag on %s", (type) => {
    const { thumb, track } = mount()
    thumb.setPointerCapture = vi.fn()
    fire(thumb, pointer("pointerdown", { clientY: 10 }))
    fire(thumb, pointer(type))
    expect(track.dataset.dragging).toBeUndefined()
    act(() => void vi.advanceTimersByTime(OVERLAY_SCROLLBAR_IDLE_MS))
    expect(track.dataset.visible).toBe("false")
  })

  it("maps a thumb drag onto the scroll range", () => {
    const { viewport, thumb } = mount()
    thumb.setPointerCapture = vi.fn()
    fire(thumb, pointer("pointerdown", { clientY: 50 }))
    // Range 600 over a 392 track minus a 100 thumb gives 292px of travel.
    fire(thumb, pointer("pointermove", { clientY: 50 + 146 }))
    expect(viewport.scrollTop).toBeCloseTo(300)
    fire(thumb, pointer("pointerup"))
    fire(thumb, pointer("pointermove", { clientY: 400 }))
    expect(viewport.scrollTop).toBeCloseTo(300)
  })

  it("centres the thumb on a track click", () => {
    const { viewport, track } = mount()
    track.getBoundingClientRect = () => ({ top: 100, height: 392 }) as DOMRect
    fire(track, pointer("pointerdown", { clientY: 100 + 50 + 146 }))
    expect(viewport.scrollTop).toBeCloseTo(300)
    fire(track, pointer("pointerdown", { clientY: 5000 }))
    expect(viewport.scrollTop).toBeCloseTo(600)
  })

  it("scrolls the viewport when the wheel turns over the track", () => {
    const { viewport, track } = mount()
    viewport.scrollBy = vi.fn()
    const wheel = new Event("wheel") as Event & { deltaY: number; deltaMode: number }
    wheel.deltaY = 120
    wheel.deltaMode = 0
    fire(track, wheel)
    expect(viewport.scrollBy).toHaveBeenCalledWith({ top: 120 })
  })

  it("sizes the edge fades by how much content is beyond each edge", () => {
    const { viewport } = mount()
    const frame = vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((run) => {
      run(0)
      return 0
    })
    viewport.scrollTop = 0
    fireEvent.scroll(viewport)
    expect(viewport.style.getPropertyValue("--fade-top")).toBe("0.0px")
    expect(viewport.style.getPropertyValue("--fade-bottom")).toBe("24.0px")

    viewport.scrollTop = 600
    fireEvent.scroll(viewport)
    expect(viewport.style.getPropertyValue("--fade-top")).toBe("24.0px")
    expect(viewport.style.getPropertyValue("--fade-bottom")).toBe("0.0px")
    frame.mockRestore()
  })
})
