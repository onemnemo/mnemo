import { useCallback, useEffect, useRef, useState, type RefObject } from "react"

import { cameraSignal } from "../canvas/camera-signal"
import type { CanvasRuntime } from "../canvas/runtime"
import type { Point, Scene } from "../model/scene"

export interface StarterPlacement {
  at: Point
  pane: { width: number; height: number }
}

const GAP_BELOW_ROOT = 28

export function useStarter(
  initial: boolean,
  scene: Scene | null,
  runtime: RefObject<CanvasRuntime | null>,
  pane: RefObject<HTMLElement | null>,
): { open: boolean; close: () => void; placement: StarterPlacement | null } {
  const [open, setOpen] = useState(initial)
  const [placement, setPlacement] = useState<StarterPlacement | null>(null)
  const baseline = useRef<number | null>(null)
  const elementCount = scene ? scene.elements.length : null

  useEffect(() => {
    if (elementCount === null) return
    if (baseline.current === null) baseline.current = elementCount
    else if (elementCount > baseline.current) setOpen(false)
  }, [elementCount])

  useEffect(() => {
    const root = scene?.elements[0]
    if (!open || !root) return
    const place = () => {
      const at = runtime.current?.toPane({ x: root.x + root.width / 2, y: root.y + root.height })
      const bounds = pane.current
      if (!at || !bounds) return
      setPlacement({ at: { x: at.x, y: at.y + GAP_BELOW_ROOT }, pane: { width: bounds.clientWidth, height: bounds.clientHeight } })
    }
    place()
    return cameraSignal.subscribe(place)
  }, [open, scene, runtime, pane])

  const close = useCallback(() => setOpen(false), [])
  return { open, close, placement }
}
