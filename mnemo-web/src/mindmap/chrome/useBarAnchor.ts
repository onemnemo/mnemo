import { useLayoutEffect, useRef, type RefObject } from "react"

import type { CanvasRuntime } from "../canvas/runtime"
import type { SceneIndex } from "../canvas/scene-index"
import type { Point } from "../model/scene"
import { barScale, nextPlacement } from "./anchor"
import { useDockedEdge } from "./toolbar/docked-edge"
import { dockClearance } from "./toolbar/placement"

export type Held<T> = { readonly current: T | null }

export function useBarAnchor(
  runtime: Held<CanvasRuntime>,
  pane: Held<HTMLElement>,
  locate: (index: SceneIndex) => Point | null,
): RefObject<HTMLDivElement | null> {
  const bar = useRef<HTMLDivElement>(null)
  const live = useRef(locate)
  live.current = locate
  const docked = useDockedEdge()

  useLayoutEffect(() => {
    let frame = 0
    let last: Point | null = null
    let lastScale = 0
    const clearance = dockClearance(docked)

    const place = () => {
      frame = requestAnimationFrame(place)

      const node = bar.current
      const camera = runtime.current
      const host = pane.current
      if (!node || !camera || !host) {
        return
      }

      const scale = barScale(camera.viewport().zoom)
      if (scale !== lastScale) {
        last = null
        lastScale = scale
        node.style.scale = String(scale)
      }

      const next = nextPlacement({
        world: live.current(camera.index()),
        toPane: (point) => camera.toPane(point),
        // Offset sizes are read. A rect read mid scale-in comes back shrunk.
        measure: () => ({
          bar: { width: node.offsetWidth, height: node.offsetHeight },
          pane: { width: host.clientWidth, height: host.clientHeight },
        }),
        last,
        clearance,
        scale,
      })
      if (!next) {
        return
      }

      last = next.anchor
      node.style.left = `${next.at.x}px`
      node.style.top = `${next.at.y}px`
      // Hidden until placed. The runtime is built in a passive effect and has no camera for one frame.
      node.style.visibility = "visible"
    }

    place()
    return () => cancelAnimationFrame(frame)
  }, [pane, runtime, docked])

  return bar
}
