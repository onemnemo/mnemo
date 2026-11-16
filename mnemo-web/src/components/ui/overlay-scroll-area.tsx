import { useEffect, useRef } from "react"
import type { ReactNode, RefObject } from "react"

import { cn } from "@/lib/utils"

/** How long the thumb stays after the last scroll or pointer movement. */
export const OVERLAY_SCROLLBAR_IDLE_MS = 800

const FADE_PX = 24
const MIN_THUMB_PX = 28

let registered = false
// Registered so the fade lengths do not inherit into every row of a long list.
function registerFadeProperties() {
  if (registered) return
  registered = true
  for (const name of ["--fade-top", "--fade-bottom"]) {
    try {
      CSS.registerProperty({ name, syntax: "<length>", inherits: false, initialValue: "0px" })
    } catch {
      // Already registered, or not supported.
    }
  }
}

/** A scroll area with a thin overlay scrollbar and edge fades. */
export function OverlayScrollArea({
  children,
  className,
  viewportClassName,
  viewportRef,
  fade = FADE_PX,
}: {
  children: ReactNode
  className?: string
  viewportClassName?: string
  /** The scrolling element, for callers that scroll it or measure against it. */
  viewportRef?: RefObject<HTMLDivElement | null>
  fade?: number
}) {
  const ownViewport = useRef<HTMLDivElement>(null)
  const viewport = viewportRef ?? ownViewport
  const content = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const thumb = useRef<HTMLDivElement>(null)

  useEffect(() => {
    registerFadeProperties()
    const view = viewport.current
    const trackEl = track.current
    const thumbEl = thumb.current
    const contentEl = content.current
    if (!view || !trackEl || !thumbEl || !contentEl) return

    let frame = 0
    let hideTimer: ReturnType<typeof setTimeout> | undefined
    let hovering = false
    let dragging = false
    let visible = false
    trackEl.dataset.visible = "false"
    delete trackEl.dataset.dragging

    const setVisible = (next: boolean) => {
      if (visible === next) return
      visible = next
      trackEl.dataset.visible = next ? "true" : "false"
    }

    const armHide = () => {
      clearTimeout(hideTimer)
      hideTimer = setTimeout(() => {
        if (!hovering && !dragging) setVisible(false)
      }, OVERLAY_SCROLLBAR_IDLE_MS)
    }

    const reveal = () => {
      if (view.scrollHeight - view.clientHeight <= 1) return
      setVisible(true)
      armHide()
    }

    let lastTop = ""
    let lastBottom = ""
    let lastScrollable = ""
    let lastSize = -1
    let lastOffset = -1

    const paint = () => {
      frame = 0
      const scrollHeight = view.scrollHeight
      const clientHeight = view.clientHeight
      const scrollTop = view.scrollTop
      const room = trackEl.clientHeight
      const range = scrollHeight - clientHeight
      const scrollable = range > 1
      const top = scrollable ? `${Math.max(0, Math.min(fade, scrollTop)).toFixed(1)}px` : "0.0px"
      const bottom = scrollable ? `${Math.max(0, Math.min(fade, range - scrollTop)).toFixed(1)}px` : "0.0px"
      const size = Math.min(room, Math.max(MIN_THUMB_PX, (clientHeight / scrollHeight) * room))
      const offset = scrollable ? (scrollTop / range) * (room - size) : 0

      if (top !== lastTop) view.style.setProperty("--fade-top", (lastTop = top))
      if (bottom !== lastBottom) view.style.setProperty("--fade-bottom", (lastBottom = bottom))
      const flag = scrollable ? "true" : "false"
      if (flag !== lastScrollable) trackEl.dataset.scrollable = lastScrollable = flag
      if (!scrollable) {
        hovering = false
        setVisible(false)
        return
      }
      if (size !== lastSize) thumbEl.style.height = `${(lastSize = size)}px`
      if (offset !== lastOffset) thumbEl.style.transform = `translateY(${(lastOffset = offset)}px)`
    }

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(paint)
    }

    const onScroll = () => {
      schedule()
      reveal()
    }

    let grabAt = 0
    let grabScroll = 0

    const onThumbDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      event.preventDefault()
      dragging = true
      grabAt = event.clientY
      grabScroll = view.scrollTop
      thumbEl.setPointerCapture(event.pointerId)
      setVisible(true)
      trackEl.dataset.dragging = "true"
    }
    const onThumbMove = (event: PointerEvent) => {
      if (!dragging) return
      const range = view.scrollHeight - view.clientHeight
      const room = trackEl.clientHeight - thumbEl.offsetHeight
      if (room > 0) view.scrollTop = grabScroll + ((event.clientY - grabAt) / room) * range
    }
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? view.clientHeight : 1
      view.scrollBy({ top: event.deltaY * unit })
    }
    const onThumbUp = () => {
      if (!dragging) return
      dragging = false
      delete trackEl.dataset.dragging
      armHide()
    }
    const onTrackDown = (event: PointerEvent) => {
      if (event.target !== trackEl || event.button !== 0) return
      const box = trackEl.getBoundingClientRect()
      const range = view.scrollHeight - view.clientHeight
      const room = box.height - thumbEl.offsetHeight
      if (room <= 0) return
      const centre = event.clientY - box.top - thumbEl.offsetHeight / 2
      view.scrollTop = (Math.min(room, Math.max(0, centre)) / room) * range
    }
    const onEnter = () => {
      hovering = true
      reveal()
    }
    const onLeave = () => {
      hovering = false
      armHide()
    }

    view.addEventListener("scroll", onScroll, { passive: true })
    trackEl.addEventListener("wheel", onWheel, { passive: true })
    trackEl.addEventListener("pointerdown", onTrackDown)
    trackEl.addEventListener("pointerenter", onEnter)
    trackEl.addEventListener("pointerleave", onLeave)
    thumbEl.addEventListener("pointerdown", onThumbDown)
    thumbEl.addEventListener("pointermove", onThumbMove)
    thumbEl.addEventListener("pointerup", onThumbUp)
    thumbEl.addEventListener("pointercancel", onThumbUp)
    thumbEl.addEventListener("lostpointercapture", onThumbUp)

    const observer = new ResizeObserver(schedule)
    observer.observe(view)
    observer.observe(contentEl)
    paint()

    return () => {
      view.removeEventListener("scroll", onScroll)
      trackEl.removeEventListener("wheel", onWheel)
      trackEl.removeEventListener("pointerdown", onTrackDown)
      trackEl.removeEventListener("pointerenter", onEnter)
      trackEl.removeEventListener("pointerleave", onLeave)
      thumbEl.removeEventListener("pointerdown", onThumbDown)
      thumbEl.removeEventListener("pointermove", onThumbMove)
      thumbEl.removeEventListener("pointerup", onThumbUp)
      thumbEl.removeEventListener("pointercancel", onThumbUp)
      thumbEl.removeEventListener("lostpointercapture", onThumbUp)
      observer.disconnect()
      clearTimeout(hideTimer)
      cancelAnimationFrame(frame)
    }
  }, [viewport, fade])

  return (
    <div className={cn("relative", className)}>
      <div
        ref={viewport}
        data-overlay-viewport
        style={{ scrollPaddingBlock: fade }}
        className={cn(
          "h-full overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          "[--fade-top:0px] [--fade-bottom:0px]",
          "[mask-image:linear-gradient(to_bottom,transparent,#000_var(--fade-top),#000_calc(100%_-_var(--fade-bottom)),transparent)]",
          viewportClassName,
        )}
      >
        <div ref={content}>{children}</div>
      </div>
      <div
        ref={track}
        aria-hidden="true"
        data-overlay-track
        data-visible="false"
        data-scrollable="false"
        className="group/track pointer-events-none absolute inset-y-1 right-0 z-10 w-2 data-[scrollable=true]:data-[visible=true]:pointer-events-auto"
      >
        <div
          ref={thumb}
          data-overlay-thumb
          className={cn(
            "absolute right-[2px] top-0 w-[5px] rounded-full bg-ink-3 opacity-0 transition-[opacity,width,background-color] ease-out",
            "group-data-[visible=true]/track:opacity-50 hover:!w-[7px] hover:!opacity-80 group-data-[dragging=true]/track:!w-[7px] group-data-[dragging=true]/track:!opacity-80",
          )}
          style={{ transitionDuration: "var(--duration-normal)" }}
        />
      </div>
    </div>
  )
}
