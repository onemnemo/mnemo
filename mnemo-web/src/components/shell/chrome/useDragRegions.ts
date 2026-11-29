import { useEffect } from "react"

import { windowPlatform } from "@/lib/platform"
import { isNativeWindow, reportDragRegions, type DragRect } from "@/lib/window"

export function useDragRegions(): void {
  useEffect(() => {
    if (!isNativeWindow) return

    let frame = 0
    let lastPublished = ""
    const resizeObserver = new ResizeObserver(schedule)
    const observed = new Set<Element>()

    function clamped(element: Element): DragRect | null {
      const style = getComputedStyle(element)
      if (style.pointerEvents === "none" || style.visibility === "hidden") return null

      const box = element.getBoundingClientRect()
      // Rounded outward so a control keeps its edge pixel.
      const x = Math.max(0, Math.floor(box.left))
      const y = Math.max(0, Math.floor(box.top))
      const w = Math.min(window.innerWidth, Math.ceil(box.right)) - x
      const h = Math.min(window.innerHeight, Math.ceil(box.bottom)) - y
      return w > 0 && h > 0 ? { x, y, w, h } : null
    }

    function collect(): { drag: DragRect[]; noDrag: DragRect[] } {
      for (const modal of document.querySelectorAll('[aria-modal="true"]')) {
        if (clamped(modal)) return { drag: [], noDrag: [] }
      }

      const drag: DragRect[] = []
      const noDrag: DragRect[] = []
      const surfaces = document.querySelectorAll<HTMLElement>(".drag-region")

      for (const surface of surfaces) {
        if (surface.closest("[inert]")) continue
        const rect = clamped(surface)
        if (!rect) continue
        drag.push(rect)
        // Must match the controls index.css opts out of drag.
        for (const control of surface.querySelectorAll("button, a, input")) {
          const carved = clamped(control)
          if (carved) noDrag.push(carved)
        }
      }

      for (const element of document.querySelectorAll(".no-drag, [data-radix-popper-content-wrapper]")) {
        if (element.closest("[inert]")) continue
        const carved = clamped(element)
        if (carved) noDrag.push(carved)
      }

      return { drag, noDrag }
    }

    function publish(): void {
      frame = 0

      const regions = collect()
      const key = JSON.stringify(regions)
      if (key !== lastPublished) {
        lastPublished = key
        reportDragRegions(regions.drag, regions.noDrag)
      }

      // Re-anchored on each publish so a bar that mounts later is watched from its first frame.
      const current = new Set<Element>([document.documentElement, ...document.querySelectorAll(".drag-region")])
      for (const element of observed) {
        if (!current.has(element)) {
          resizeObserver.unobserve(element)
          observed.delete(element)
        }
      }
      for (const element of current) {
        if (!observed.has(element)) {
          resizeObserver.observe(element)
          observed.add(element)
        }
      }
    }

    function schedule(): void {
      if (!frame) frame = requestAnimationFrame(publish)
    }

    publish()

    // Hover styling must avoid class changes or this observer would fire every frame.
    const mutationObserver = new MutationObserver(schedule)
    mutationObserver.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["class", "inert"],
    })
    window.addEventListener("resize", schedule)
    // A slide moves an element without touching the DOM. Only Linux reads the rectangles so slides are watched there alone.
    const watchSlides = windowPlatform() === "linux"
    if (watchSlides) {
      document.addEventListener("transitionend", schedule)
      document.addEventListener("transitioncancel", schedule)
    }

    return () => {
      if (frame) cancelAnimationFrame(frame)
      resizeObserver.disconnect()
      mutationObserver.disconnect()
      window.removeEventListener("resize", schedule)
      if (watchSlides) {
        document.removeEventListener("transitionend", schedule)
        document.removeEventListener("transitioncancel", schedule)
      }
    }
  }, [])
}
