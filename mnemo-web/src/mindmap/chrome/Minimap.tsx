import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react"

import { useT } from "@/i18n/useT"

import type { CanvasRuntime } from "../canvas/runtime"
import { createCssColorResolver } from "../canvas/css-color"
import type { Scene, SceneElement, Viewport } from "../model/scene"
import {
  minimapToWorld,
  paintSelection,
  paintSwatches,
  paintViewport,
  projectMinimap,
  type MinimapProjection,
} from "./minimap-paint"
import type { Held } from "./useBarAnchor"

// CSS pixels.
const WIDTH = 204
const HEIGHT = 124

// Past this many rings cost a stroke each on every camera frame.
const RING_LIMIT = 200

export type MinimapSink = { current: ((viewport: Viewport) => void) | null }

export interface MindmapMinimapProps {
  scene: Scene
  runtime: Held<CanvasRuntime>
  pane: Held<HTMLElement>
  sink: MinimapSink
  selected: ReadonlySet<string>
  visible: boolean
  onHold?: (held: boolean) => void
}

// Drawn on a canvas since a map of five thousand elements would be thousands of DOM nodes.
export function MindmapMinimap({ scene, runtime, pane, sink, selected, visible, onHold }: MindmapMinimapProps) {
  const t = useT()
  const surface = useRef<HTMLCanvasElement>(null)
  const swatches = useRef<HTMLCanvasElement | null>(null)
  const projection = useRef<MinimapProjection | null>(null)
  const lastCamera = useRef<Viewport | null>(null)
  const dragging = useRef(false)
  const hovered = useRef(false)
  const byId = useRef(new Map<string, SceneElement>())
  const rings = useRef<SceneElement[]>([])
  const shown = useRef(visible)
  shown.current = visible
  const colors = useMemo(() => createCssColorResolver(), [])
  const theme = useThemeVariant()

  const composite = useCallback(() => {
    const node = surface.current
    const context = shown.current ? node?.getContext("2d") : null
    if (!node || !context) {
      return
    }

    const ratio = window.devicePixelRatio || 1
    const backing = Math.round(WIDTH * ratio)
    if (node.width !== backing) {
      node.width = backing
      node.height = Math.round(HEIGHT * ratio)
    }

    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.clearRect(0, 0, WIDTH, HEIGHT)
    if (swatches.current) {
      context.drawImage(swatches.current, 0, 0, WIDTH, HEIGHT)
    }

    const resolve = (color: string) => colors.resolve(color)
    if (projection.current) {
      paintSelection(context, rings.current, projection.current, resolve)
    }

    const host = pane.current
    if (lastCamera.current && projection.current && host) {
      paintViewport(
        context,
        lastCamera.current,
        { width: host.clientWidth, height: host.clientHeight },
        projection.current,
        { width: WIDTH, height: HEIGHT },
        resolve,
        hovered.current || dragging.current,
      )
    }
  }, [pane, colors])

  // Rebuilds the swatches when the document or theme changes.
  useLayoutEffect(() => {
    byId.current = new Map(scene.elements.map((element) => [element.id, element]))
    if (!visible) {
      hovered.current = false
      if (dragging.current) {
        dragging.current = false
        onHold?.(false)
      }
      return
    }
    const bitmap = swatches.current ?? document.createElement("canvas")
    swatches.current = bitmap

    const ratio = window.devicePixelRatio || 1
    bitmap.width = Math.round(WIDTH * ratio)
    bitmap.height = Math.round(HEIGHT * ratio)

    projection.current = projectMinimap(scene.elements, WIDTH, HEIGHT)
    const context = bitmap.getContext("2d")
    if (context) {
      // Swatch colours are theme variables so cached answers must be dropped.
      colors.invalidate()
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, WIDTH, HEIGHT)
      if (projection.current) {
        paintSwatches(context, scene.elements, projection.current, (color) => colors.resolve(color))
      }
    }

    lastCamera.current = runtime.current?.viewport() ?? lastCamera.current
    composite()
  }, [scene, theme, colors, composite, runtime, visible, onHold])

  useLayoutEffect(() => {
    const picked: SceneElement[] = []
    if (selected.size <= RING_LIMIT) {
      for (const id of selected) {
        const element = byId.current.get(id)
        if (element) {
          picked.push(element)
        }
      }
    }
    rings.current = picked
    composite()
  }, [selected, scene, composite])

  useLayoutEffect(() => {
    const onCamera = (viewport: Viewport) => {
      lastCamera.current = viewport
      composite()
    }
    sink.current = onCamera
    return () => {
      if (sink.current === onCamera) {
        sink.current = null
      }
    }
  }, [sink, composite])

  const recenter = (event: PointerEvent<HTMLCanvasElement>) => {
    const camera = runtime.current
    const host = pane.current
    const map = projection.current
    if (!camera || !host || !map) {
      return
    }

    const box = event.currentTarget.getBoundingClientRect()
    const at = minimapToWorld({ x: event.clientX - box.left, y: event.clientY - box.top }, map)
    const { zoom } = camera.viewport()
    camera.setViewport({
      zoom,
      x: at.x - host.clientWidth / (2 * zoom),
      y: at.y - host.clientHeight / (2 * zoom),
    })
  }

  const release = () => {
    if (!dragging.current) {
      return
    }
    dragging.current = false
    onHold?.(false)
    composite()
  }

  const light = (on: boolean) => {
    hovered.current = on
    composite()
  }

  return (
    <canvas
      ref={surface}
      aria-label={t("Mindmap", "Minimap")}
      style={{ width: WIDTH, height: HEIGHT }}
      className="block cursor-grab touch-none active:cursor-grabbing"
      onPointerEnter={() => light(true)}
      onPointerLeave={() => light(false)}
      onPointerDown={(event) => {
        if (event.button !== 0) {
          return
        }
        dragging.current = true
        onHold?.(true)
        // Recenter first so a refused pointer capture does not cost the click.
        recenter(event)
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (dragging.current) {
          recenter(event)
        }
      }}
      onPointerUp={(event) => {
        event.currentTarget.releasePointerCapture(event.pointerId)
        release()
      }}
      onPointerCancel={release}
      onLostPointerCapture={release}
    />
  )
}

function useThemeVariant(): string | null {
  const [theme, setTheme] = useState(() => document.documentElement.getAttribute("data-theme"))

  useEffect(() => {
    const watcher = new MutationObserver(() =>
      setTheme(document.documentElement.getAttribute("data-theme")),
    )
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
    return () => watcher.disconnect()
  }, [])

  return theme
}
