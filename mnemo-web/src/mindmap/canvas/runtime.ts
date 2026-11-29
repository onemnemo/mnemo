import { isEditableTarget } from "@/keybinds/chord"

import { panBy, svgCameraTransform, worldTransform, zoomAt } from "./camera"
import { onNode, panModifier } from "./pan-gesture"
import { EDGE_HIT_PIXELS, hitEdge } from "../interaction/hit-test"
import { createCssColorResolver } from "./css-color"
import { createCuller } from "./culler"
import { createEdgeCanvasRenderer, type EdgeCanvasRenderer } from "./edge-canvas"
import { createEdgeStrategySelector, type EdgeStrategy } from "./edge-strategy"
import type { EdgeMode } from "./edge-style"
import { LodController } from "./lod"
import { MotionHint } from "./motion"
import { createSceneIndex, edgeCullKey, nodeCullKey, type SceneIndex } from "./scene-index"
import { boundsOf, fitZoom, type Point, type Scene, type Viewport } from "../model/scene"

export interface EdgeElements {
  readonly edgeCamera: SVGGElement | null
  readonly edgeCanvas: HTMLCanvasElement | null
}

export interface CanvasElements extends EdgeElements {
  readonly pane: HTMLElement
  readonly world: HTMLElement
  readonly background: HTMLElement | null
  readonly overlayCamera?: { current: SVGGElement | null }
}

export interface CanvasRuntimeOptions {
  readonly scene: Scene
  readonly elements: CanvasElements
  readonly strategy?: EdgeStrategy
  readonly edgeMode: EdgeMode
  // Nothing is drawn on the new substrate until rebindEdges is called.
  readonly onEdgeMode?: (next: EdgeMode) => void
  // Not fired for element moves that leave the camera still.
  readonly onCameraChange?: (viewport: Viewport) => void
  readonly onCameraSettled?: (viewport: Viewport) => void
  readonly onFitClamped?: () => void
  readonly canPrimaryPan?: () => boolean
  readonly primaryPans?: () => boolean
  readonly readOnly?: boolean
}

export interface CanvasRuntime {
  viewport(): Viewport
  setViewport(next: Viewport): void
  fit(): void
  zoomBy(factor: number): void
  rebindEdges(next: EdgeElements): void
  spacePan(): boolean
  toCanvas(clientX: number, clientY: number): Point
  toPane(point: Point): Point
  // The canvas caches each edge's curve. Name the edges whose endpoints moved.
  redraw(movedEdgeIds?: readonly string[]): void
  // The culler's grid is stale while a drag moves them.
  pin(elementIds: readonly string[], edgeIds: readonly string[]): void
  unpin(): void
  hold(elementIds: readonly string[], edgeIds: readonly string[]): () => void
  index(): SceneIndex
  cancelGesture(): void
  dispose(): void
}

const BACKGROUND_TILE = 24

// Below this the grid crowds and beats against the pixels.
const MIN_BACKGROUND_STEP = 18

export function backgroundStep(zoom: number): number {
  const step = BACKGROUND_TILE * zoom
  if (!(step > 0)) {
    return BACKGROUND_TILE
  }

  // Only coarsen. Subdividing would draw lines at world positions the document does not have.
  const doublings = Math.max(0, Math.ceil(Math.log2(MIN_BACKGROUND_STEP / step)))
  return step * 2 ** doublings
}

function wrap(value: number, size: number): number {
  return ((value % size) + size) % size
}

export function createCanvasRuntime(options: CanvasRuntimeOptions): CanvasRuntime {
  const { scene, elements } = options
  const strategy: EdgeStrategy = options.strategy ?? "hybrid"

  let viewport: Viewport = { x: 0, y: 0, zoom: 1 }
  let mode: EdgeMode = options.edgeMode
  let edgeCamera = elements.edgeCamera
  let edgeCanvas = elements.edgeCanvas

  const index = createSceneIndex(scene, elements.pane, mode, elements.world)
  const culler = createCuller(index.cullTargets(), true)
  const lod = new LodController(elements.world)
  const motion = new MotionHint(elements.world)
  const selector = createEdgeStrategySelector(strategy, viewport.zoom)

  const colors = createCssColorResolver()
  let edgeRenderer: EdgeCanvasRenderer | null = null

  const openCanvas = (): void => {
    if (!edgeCanvas || edgeRenderer) {
      return
    }
    edgeRenderer = createEdgeCanvasRenderer({
      canvas: edgeCanvas,
      context: canvasContext(edgeCanvas),
      edges: scene.edges,
      boxOf: (id) => index.boxOf(id),
      resolveColor: (color) => colors.resolve(color),
    })
    edgeRenderer.resize(elements.pane.clientWidth, elements.pane.clientHeight, window.devicePixelRatio || 1)
  }

  const closeCanvas = (): void => {
    edgeRenderer?.dispose()
    edgeRenderer = null
  }

  let settleTimer = 0
  let pendingFit = false

  const applyCamera = (notify = true): void => {
    // Runs ahead of the transform write. The motion hint is on for the frame that moves the map.
    motion.moved()
    elements.world.style.transform = worldTransform(viewport)
    index.writeZoom(viewport.zoom)
    if (edgeCamera) {
      edgeCamera.setAttribute("transform", svgCameraTransform(viewport))
    }
    if (elements.overlayCamera?.current) {
      elements.overlayCamera.current.setAttribute("transform", svgCameraTransform(viewport))
    }
    if (elements.background) {
      const step = backgroundStep(viewport.zoom)
      elements.background.style.backgroundSize = `${step}px ${step}px`
      // Wrapped into one tile. A large offset loses its fraction and the grid jitters.
      elements.background.style.backgroundPosition = `${wrap(-viewport.x * viewport.zoom, step)}px ${wrap(-viewport.y * viewport.zoom, step)}px`
    }

    // Before the swap's early return so the minimap hears a substrate crossing too.
    if (notify) {
      options.onCameraChange?.(viewport)
    }

    // Read once before the writes to avoid a reflow mid-frame.
    const paneWidth = elements.pane.clientWidth
    const paneHeight = elements.pane.clientHeight

    culler.update(viewport, paneWidth, paneHeight)
    lod.apply(viewport.zoom)

    const swapped = selector.update(viewport.zoom)
    if (swapped && swapped !== mode) {
      // A hidden layer still costs a frame so it is removed rather than hidden.
      mode = swapped
      if (mode !== "canvas") {
        closeCanvas()
      }
      edgeCamera = null
      edgeCanvas = null
      options.onEdgeMode?.(mode)
      return
    }

    if (mode === "canvas" && edgeRenderer) {
      // The device pixel ratio is read here. It can change without the pane's box changing.
      edgeRenderer.resize(paneWidth, paneHeight, window.devicePixelRatio || 1)
      edgeRenderer.draw(viewport, culler.renderedEdgeIds())
    }

    if (notify && options.onCameraSettled) {
      window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(() => options.onCameraSettled?.(viewport), 120)
    }
  }

  const fit = (): void => {
    const width = elements.pane.clientWidth
    const height = elements.pane.clientHeight
    if (width === 0 || height === 0 || scene.elements.length === 0) {
      pendingFit = true
      return
    }

    pendingFit = false
    const bounds = boundsOf(scene.elements)
    const { zoom, clampedToFloor } = fitZoom(bounds, width, height)
    viewport = {
      zoom,
      x: (bounds.minX + bounds.maxX) / 2 - width / (2 * zoom),
      y: (bounds.minY + bounds.maxY) / 2 - height / (2 * zoom),
    }
    applyCamera()
    if (clampedToFloor) {
      options.onFitClamped?.()
    }
  }

  const resize = (): void => {
    if (edgeRenderer) {
      edgeRenderer.resize(
        elements.pane.clientWidth,
        elements.pane.clientHeight,
        window.devicePixelRatio || 1,
      )
    }
    if (pendingFit) {
      fit()
      return
    }
    applyCamera()
  }

  let panning = false
  let panPointer = -1
  // Travel comes from the client position. WebKit reports movementX as zero.
  let panLast = { x: 0, y: 0 }
  let spaceHeld = false

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    // Shift on a plain wheel pans for engines that do not fold the notch into deltaX.
    if (event.deltaX !== 0 || event.shiftKey) {
      viewport =
        event.deltaX !== 0
          ? panBy(viewport, -event.deltaX, -event.deltaY)
          : panBy(viewport, -event.deltaY, 0)
      applyCamera()
      return
    }
    const rect = elements.pane.getBoundingClientRect()
    viewport = zoomAt(viewport, event.deltaY, event.clientX - rect.left, event.clientY - rect.top)
    applyCamera()
  }

  const beginPan = (event: PointerEvent): void => {
    panning = true
    panPointer = event.pointerId
    panLast = { x: event.clientX, y: event.clientY }
    elements.pane.setPointerCapture(event.pointerId)
    elements.pane.style.cursor = "grabbing"
    event.preventDefault()
  }

  const overEdge = (event: PointerEvent): boolean => {
    const rect = elements.pane.getBoundingClientRect()
    const point = {
      x: viewport.x + (event.clientX - rect.left) / viewport.zoom,
      y: viewport.y + (event.clientY - rect.top) / viewport.zoom,
    }
    return (
      hitEdge({
        edges: scene.edges,
        boxOf: (id) => index.boxOf(id),
        point,
        tolerance: EDGE_HIT_PIXELS / viewport.zoom,
      }) != null
    )
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (isEditableTarget(event.target) || (event.target as HTMLElement | null)?.closest?.("[data-mm-editor]")) {
      return
    }
    if (event.button === 1 || (event.button === 0 && (event.altKey || spaceHeld || options.primaryPans?.()))) {
      beginPan(event)
      return
    }
    if (
      event.button === 0 &&
      panModifier(event) &&
      (options.canPrimaryPan?.() ?? true) &&
      !onNode(event.target) &&
      !overEdge(event)
    ) {
      beginPan(event)
    }
  }

  // Stops the middle-click autoscroll. It starts on the mouse event and ignores a prevented pointerdown.
  const onMouseDown = (event: MouseEvent): void => {
    if (event.button === 1) {
      event.preventDefault()
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code !== "Space" || event.repeat || isEditableTarget(event.target)) {
      return
    }
    event.preventDefault()
    if (!spaceHeld) {
      spaceHeld = true
      if (!panning) {
        elements.pane.style.cursor = "grab"
      }
    }
  }

  const releaseSpace = (): void => {
    if (!spaceHeld) {
      return
    }
    spaceHeld = false
    if (!panning) {
      elements.pane.style.cursor = ""
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === "Space") {
      releaseSpace()
    }
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (!panning || event.pointerId !== panPointer) {
      return
    }
    viewport = panBy(viewport, event.clientX - panLast.x, event.clientY - panLast.y)
    panLast = { x: event.clientX, y: event.clientY }
    applyCamera()
  }

  const endPan = (event: PointerEvent): void => {
    if (!panning || event.pointerId !== panPointer) {
      return
    }
    panning = false
    panPointer = -1
    elements.pane.releasePointerCapture(event.pointerId)
    elements.pane.style.cursor = spaceHeld ? "grab" : ""
  }

  elements.pane.addEventListener("wheel", onWheel, { passive: false })
  elements.pane.addEventListener("mousedown", onMouseDown)
  elements.pane.addEventListener("pointerdown", onPointerDown)
  elements.pane.addEventListener("pointermove", onPointerMove)
  elements.pane.addEventListener("pointerup", endPan)
  elements.pane.addEventListener("pointercancel", endPan)
  const heardKeys = options.readOnly !== true
  if (heardKeys) {
    elements.pane.addEventListener("keydown", onKeyDown)
    // The key-up is heard on the window. A release with focus elsewhere still ends the pan.
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", releaseSpace)
  }

  const observer = new ResizeObserver(resize)
  observer.observe(elements.pane)

  // The canvas holds resolved colours so it must hear of a theme change first.
  const themeWatcher = new MutationObserver(() => {
    colors.invalidate()
    edgeRenderer?.invalidateStyles()
    applyCamera()
  })
  themeWatcher.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })

  if (mode === "canvas") {
    openCanvas()
  }
  resize()

  return {
    viewport: () => viewport,

    setViewport(next) {
      viewport = next
      applyCamera()
    },

    fit,

    spacePan: () => spaceHeld,

    zoomBy(factor) {
      const width = elements.pane.clientWidth / 2
      const height = elements.pane.clientHeight / 2
      viewport = zoomAt(viewport, -Math.log(factor) / 0.002, width, height)
      applyCamera()
    },

    toCanvas(clientX, clientY) {
      const rect = elements.pane.getBoundingClientRect()
      return {
        x: viewport.x + (clientX - rect.left) / viewport.zoom,
        y: viewport.y + (clientY - rect.top) / viewport.zoom,
      }
    },

    toPane: (point) => ({
      x: (point.x - viewport.x) * viewport.zoom,
      y: (point.y - viewport.y) * viewport.zoom,
    }),

    redraw(movedEdgeIds) {
      if (movedEdgeIds && movedEdgeIds.length > 0) {
        edgeRenderer?.invalidate(movedEdgeIds)
      }
      applyCamera(false)
    },

    pin(elementIds, edgeIds) {
      const keys = elementIds.map(nodeCullKey)
      for (const id of edgeIds) {
        keys.push(edgeCullKey(id))
      }
      culler.pin(keys)
    },

    unpin: () => culler.unpinAll(),

    hold(elementIds, edgeIds) {
      const keys = elementIds.map(nodeCullKey)
      for (const id of edgeIds) {
        keys.push(edgeCullKey(id))
      }
      return culler.hold(keys)
    },

    // Replaced once the controller is installed.
    cancelGesture: () => {},

    rebindEdges(next) {
      edgeCamera = next.edgeCamera
      edgeCanvas = next.edgeCanvas
      if (mode === "canvas") {
        openCanvas()
      }
      // The index and culler hold the old layer's elements so both are rebuilt.
      index.rebindEdgeDom(mode)
      culler.rebuild()
      applyCamera()
    },

    index: () => index,

    dispose() {
      window.clearTimeout(settleTimer)
      motion.dispose()
      observer.disconnect()
      themeWatcher.disconnect()
      elements.pane.removeEventListener("wheel", onWheel)
      elements.pane.removeEventListener("mousedown", onMouseDown)
      elements.pane.removeEventListener("pointerdown", onPointerDown)
      elements.pane.removeEventListener("pointermove", onPointerMove)
      elements.pane.removeEventListener("pointerup", endPan)
      elements.pane.removeEventListener("pointercancel", endPan)
      if (heardKeys) {
        elements.pane.removeEventListener("keydown", onKeyDown)
        window.removeEventListener("keyup", onKeyUp)
        window.removeEventListener("blur", releaseSpace)
      }
      closeCanvas()
    },
  }
}

function canvasContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d")
  if (!context) {
    throw new Error("The mindmap edge canvas has no 2D context.")
  }
  return context
}
