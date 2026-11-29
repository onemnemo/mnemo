import { planDrag, positionAt, type DragPlan } from "../canvas/drag-plan"
import { bandForZoom } from "../canvas/lod"
import { panModifier } from "../canvas/pan-gesture"
import { isEditableTarget } from "@/keybinds/chord"
import type { SceneIndex } from "../canvas/scene-index"
import type { ShapeType } from "../model/document"
import type { Point, Scene, SceneElement } from "../model/scene"
import { absoluteLine, isLineShape, midpoint, type AbsoluteLine } from "../scene/line-geometry"
import { EDGE_HIT_PIXELS, hitEdge } from "./hit-test"
import {
  beginDraw,
  beginLineDrag,
  cancelLineDrag,
  dropOverlay,
  endLineDrag,
  moveLineDrag,
  plantDefaultLine,
  type LineDrag,
} from "./line-drag"
import type { LineEnd } from "./line-gesture"
import { elementsInLoop } from "./lasso"
import { beginLasso, dropLasso, endLasso, moveLasso, SVG_NS, type LassoDrag } from "./lasso-drag"
import { elementsInRect, rectBetween } from "./marquee"
import { boxChanged, type ResizeBox, type ResizeDir } from "./resize"
import { normalizeDeg, resizeRotated } from "./rotate"
import { holdGrip, openChip, placeSizeChip, releaseGrip } from "./gesture-readout"
import {
  beginRotate,
  cancelRotate,
  dropReadout as dropRotateReadout,
  endRotate,
  moveRotate,
  type RotateDrag,
} from "./rotate-drag"
import type { MindmapTool, SelectMode } from "./tool"
import {
  addElements,
  EMPTY_SELECTION,
  isEmpty,
  isSelected,
  removeElements,
  selectElements,
  selectOnly,
  toggle,
  type Selection,
} from "./selection"

type MarqueeIntent = "replace" | "add" | "subtract"

const DRAG_THRESHOLD = 4

export interface MovedElement {
  readonly id: string
  readonly x: number
  readonly y: number
}

export interface InteractionSurface {
  readonly pane: HTMLElement
  readonly index: SceneIndex
  readonly scene: Scene
  subtreeOf(id: string): readonly string[]
  toCanvas(clientX: number, clientY: number): Point
  toPane(point: Point): Point
  zoom(): number
  redraw(movedEdgeIds?: readonly string[]): void
  pin(elementIds: readonly string[], edgeIds: readonly string[]): void
  unpin(): void
  spacePan?(): boolean
}

export interface InteractionHandlers {
  selection(): Selection
  setSelection(next: Selection): void
  tool(): MindmapTool
  commitMove(moves: readonly MovedElement[]): void
  activate(id: string): void
  activateEdge(id: string): void
  plant(tool: MindmapTool, at: Point): void
  group(ids: readonly string[]): void
  commitResize(id: string, box: ResizeBox): void
  connect(fromId: string, toId: string, link: boolean): void
  chrome(id: string, part: NodeChrome): void
  armedShape(): ShapeType
  selectMode(): SelectMode
  commitRotate(id: string, degrees: number): void
  commitLine(id: string, line: AbsoluteLine): void
  draw(shape: ShapeType, line: AbsoluteLine): void
}

type Handle = ResizeDir | "rotate" | LineEnd | "bend"

const RESIZE_DIRS: ReadonlySet<string> = new Set(["nw", "n", "ne", "e", "se", "s", "sw", "w"])
const HANDLES: ReadonlySet<string> = new Set([...RESIZE_DIRS, "rotate", "start", "end", "bend"])

function isResizeDir(handle: Handle): handle is ResizeDir {
  return RESIZE_DIRS.has(handle)
}

export type NodeChrome = "task" | "ref" | "pin" | "image" | "imageMenu"

type Gesture =
  | { readonly kind: "none" }
  | {
      readonly kind: "press"
      readonly pointerId: number
      readonly elementId: string | null
      readonly startClient: Point
      readonly startCanvas: Point
      readonly selectOnUp: boolean
      readonly additive: boolean
      readonly marqueeIntent: MarqueeIntent
      readonly draws: ShapeType | null
      readonly chromeOnUp?: NodeChrome
    }
  | {
      readonly kind: "drag"
      readonly pointerId: number
      readonly plan: DragPlan
      readonly incident: readonly string[]
      readonly lines: readonly string[]
      readonly startCanvas: Point
      readonly moves: MovedElement[]
    }
  | {
      readonly kind: "marquee"
      readonly pointerId: number
      readonly startClient: Point
      readonly startCanvas: Point
      readonly intent: MarqueeIntent
      readonly groups: boolean
      readonly box: HTMLElement
    }
  | LassoDrag<MarqueeIntent>
  | {
      readonly kind: "connect"
      readonly pointerId: number
      readonly fromId: string
      readonly line: SVGSVGElement
    }
  | {
      readonly kind: "resize"
      readonly pointerId: number
      readonly id: string
      readonly dir: ResizeDir
      readonly startCanvas: Point
      readonly origin: ResizeBox
      readonly incident: readonly string[]
      readonly lines: readonly string[]
      readonly rotation: number
      box: ResizeBox
      readonly grip: Element | null
      readonly chip: HTMLElement
    }
  | RotateDrag
  | LineDrag

export interface InstalledInteraction {
  uninstall(): void
  cancel(): void
}

export function installInteraction(
  surface: InteractionSurface,
  handlers: InteractionHandlers,
): InstalledInteraction {
  const { pane, index, scene } = surface

  const frameMembers = new Map<string, readonly string[]>()
  for (const element of scene.elements) {
    if (element.content.$type === "frame") {
      const childIds = (element.content as { childIds?: string[] }).childIds
      if (childIds?.length) {
        frameMembers.set(element.id, childIds)
      }
    }
  }

  const travellingWith = (id: string): readonly string[] | undefined => {
    const members = frameMembers.get(id)
    if (!members) {
      return surface.subtreeOf(id)
    }
    const travelling = new Set(members)
    for (const memberId of members) {
      for (const descendantId of surface.subtreeOf(memberId)) {
        travelling.add(descendantId)
      }
    }
    return [...travelling]
  }

  let gesture: Gesture = { kind: "none" }

  const elementAt = (target: EventTarget | null): string | null =>
    (target as HTMLElement | null)?.closest?.<HTMLElement>(".mm-node")?.dataset.mmId ?? null

  const handleAt = (target: EventTarget | null): Handle | null => {
    const value = (target as Element | null)?.closest?.("[data-mm-handle]")?.getAttribute("data-mm-handle")
    return value && HANDLES.has(value) ? (value as Handle) : null
  }

  const heldAtBothEnds = (id: string): boolean => {
    const line = index.lineOf(id)
    return line !== undefined && line.startAt !== null && line.endAt !== null
  }

  const sweepBounds = (element: SceneElement) => {
    return index.drawnBoxOf(element.id) ?? element
  }

  const chromeAt = (target: EventTarget | null): NodeChrome | null =>
    ((target as HTMLElement | null)?.closest?.<HTMLElement>("[data-mm-chrome]")?.dataset
      .mmChrome as NodeChrome | undefined) ?? null

  const edgeAt = (point: Point): string | null =>
    hitEdge({
      edges: scene.edges,
      boxOf: (id) => index.boxOf(id),
      point,
      tolerance: EDGE_HIT_PIXELS / surface.zoom(),
    })

  const edgeLabelAt = (target: EventTarget | null): string | null =>
    (target as HTMLElement | null)?.closest?.<HTMLElement>("[data-mm-edge-label]")?.dataset.mmEdgeLabel ??
    null

  const inLabelEditor = (target: EventTarget | null): boolean =>
    (target as HTMLElement | null)?.closest?.("[data-mm-editor]") != null

  const onPointerDown = (event: PointerEvent): void => {
    // A press inside an open label field belongs to the caret and must not take focus.
    if (isEditableTarget(event.target) || inLabelEditor(event.target)) {
      return
    }
    if (
      event.button !== 0 ||
      event.altKey ||
      surface.spacePan?.() ||
      handlers.tool() === "pan" ||
      gesture.kind !== "none"
    ) {
      return
    }

    // Does not call preventDefault because that would suppress dblclick.

    pane.focus({ preventScroll: true })

    const subtractive = event.ctrlKey || event.metaKey
    const additive = event.shiftKey || subtractive
    const marqueeIntent: MarqueeIntent = subtractive
      ? "subtract"
      : event.shiftKey
        ? "add"
        : "replace"
    const startClient = { x: event.clientX, y: event.clientY }
    const startCanvas = surface.toCanvas(event.clientX, event.clientY)
    const elementId = elementAt(event.target)
    const tool = handlers.tool()

    if (panModifier(event) && isEmpty(handlers.selection()) && !elementId && !edgeAt(startCanvas)) {
      return
    }

    const handle = handleAt(event.target)
    const grabbed = handle && elementId ? index.boxOf(elementId) : undefined
    if (handle && elementId && grabbed) {
      if (handle === "rotate") {
        gesture = beginRotate(surface, elementId, grabbed, event, startCanvas)
        return
      }
      if (!isResizeDir(handle)) {
        gesture = beginLineDrag(surface, elementId, handle, event.pointerId) ?? gesture
        return
      }
      const incident = index.incidentEdges([elementId])
      const lines = index.linesToRepaint([elementId])
      pane.setPointerCapture(event.pointerId)
      surface.pin([elementId, ...lines], incident)
      const chip = openChip(pane)
      placeSizeChip(chip, pane, index.hostFor(elementId), grabbed.width, grabbed.height)
      gesture = {
        kind: "resize",
        pointerId: event.pointerId,
        id: elementId,
        dir: handle,
        startCanvas,
        origin: grabbed,
        incident,
        lines,
        rotation: index.rotationOf(elementId),
        box: grabbed,
        grip: holdGrip(event.target),
        chip,
      }
      return
    }

    const part = elementId && tool === "select" ? chromeAt(event.target) : null
    if (part && elementId && part !== "image" && part !== "imageMenu") {
      handlers.chrome(elementId, part)
      return
    }

    if (tool === "connect" && elementId) {
      pane.setPointerCapture(event.pointerId)
      const line = openConnectLine(pane)
      gesture = { kind: "connect", pointerId: event.pointerId, fromId: elementId, line }
      handlers.setSelection(selectOnly("element", elementId))
      drawConnectLine(line, anchorOf(surface, elementId), panePoint(pane, startClient))
      return
    }

    const armed = tool === "shape" ? handlers.armedShape() : null
    if (armed && isLineShape(armed)) {
      handlers.setSelection(EMPTY_SELECTION)
      gesture = {
        kind: "press",
        pointerId: event.pointerId,
        elementId: null,
        startClient,
        startCanvas,
        selectOnUp: false,
        additive: false,
        marqueeIntent,
        draws: armed,
      }
      return
    }

    if ((tool === "node" || tool === "text" || tool === "shape" || tool === "image") && !elementId) {
      handlers.plant(tool, startCanvas)
      return
    }

    if (elementId) {
      const selection = handlers.selection()
      const already = isSelected(selection, "element", elementId)

      if (additive) {
        handlers.setSelection(toggle(selection, "element", elementId))
        return
      }
      if (!already) {
        handlers.setSelection(selectOnly("element", elementId))
      }

      gesture = {
        kind: "press",
        pointerId: event.pointerId,
        elementId,
        startClient,
        startCanvas,
        selectOnUp: already && selectionCount(selection) > 1,
        additive,
        marqueeIntent,
        draws: null,
        chromeOnUp: part ?? undefined,
      }
      return
    }

    const edgeId = edgeAt(startCanvas)
    if (edgeId) {
      const selection = handlers.selection()
      handlers.setSelection(additive ? toggle(selection, "edge", edgeId) : selectOnly("edge", edgeId))
      return
    }

    if (!additive) {
      handlers.setSelection(EMPTY_SELECTION)
    }

    gesture = {
      kind: "press",
      pointerId: event.pointerId,
      elementId: null,
      startClient,
      startCanvas,
      selectOnUp: false,
      additive,
      marqueeIntent,
      draws: null,
    }
  }

  // Capture waits for the first move. Capturing on press would stop a node receiving dblclick.
  const beginDrag = (press: Extract<Gesture, { kind: "press" }>): Gesture => {
    const plan = planDrag({
      pressedId: press.elementId!,
      selection: handlers.selection().elements,
      membersOf: travellingWith,
      positionOf: (id) => index.positionOf(id),
    })
    const incident = index.incidentEdges(plan.ids)
    const lines = index.linesToRepaint(plan.ids)
    pane.setPointerCapture(press.pointerId)
    surface.pin([...plan.ids, ...lines], incident)
    return {
      kind: "drag",
      pointerId: press.pointerId,
      plan,
      incident,
      lines,
      startCanvas: press.startCanvas,
      moves: [],
    }
  }

  const beginMarquee = (press: Extract<Gesture, { kind: "press" }>): Gesture => {
    pane.setPointerCapture(press.pointerId)
    if (handlers.tool() === "select" && handlers.selectMode() === "lasso") {
      return beginLasso(surface, press.pointerId, press.marqueeIntent, press.startCanvas, press.startClient)
    }
    return {
      kind: "marquee",
      pointerId: press.pointerId,
      startClient: press.startClient,
      startCanvas: press.startCanvas,
      intent: press.marqueeIntent,
      groups: handlers.tool() === "frame",
      box: openMarquee(pane),
    }
  }

  const onPointerMove = (event: PointerEvent): void => {
    if (gesture.kind === "none" || event.pointerId !== gesture.pointerId) {
      return
    }

    if (gesture.kind === "connect") {
      drawConnectLine(
        gesture.line,
        anchorOf(surface, gesture.fromId),
        panePoint(pane, { x: event.clientX, y: event.clientY }),
      )
      return
    }

    if (gesture.kind === "resize") {
      const at = surface.toCanvas(event.clientX, event.clientY)
      // Measured from the origin and the total delta. An accumulated delta drifts.
      gesture.box = resizeRotated(
        gesture.origin,
        gesture.dir,
        at.x - gesture.startCanvas.x,
        at.y - gesture.startCanvas.y,
        gesture.rotation,
        event.shiftKey,
      )
      index.writeBox(gesture.id, gesture.box)
      index.repaintEdges(gesture.incident)
      index.repaintLines(gesture.lines)
      surface.redraw(gesture.incident)
      placeSizeChip(gesture.chip, pane, index.hostFor(gesture.id), gesture.box.width, gesture.box.height)
      return
    }

    if (gesture.kind === "rotate") {
      moveRotate(surface, gesture, event)
      return
    }

    if (gesture.kind === "lineEnd" || gesture.kind === "bend") {
      moveLineDrag(surface, gesture, event)
      return
    }

    if (gesture.kind === "press") {
      const far =
        Math.abs(event.clientX - gesture.startClient.x) +
          Math.abs(event.clientY - gesture.startClient.y) >
        DRAG_THRESHOLD
      if (!far) {
        return
      }
      if (gesture.draws) {
        gesture = beginDraw(surface, gesture.draws, gesture.pointerId, gesture.startCanvas)
      } else if (gesture.elementId && heldAtBothEnds(gesture.elementId)) {
        return
      } else {
        gesture = gesture.elementId ? beginDrag(gesture) : beginMarquee(gesture)
      }
    }

    if (gesture.kind === "draw") {
      moveLineDrag(surface, gesture, event)
      return
    }

    if (gesture.kind === "drag") {
      const drag = gesture
      const at = surface.toCanvas(event.clientX, event.clientY)
      const dx = at.x - drag.startCanvas.x
      const dy = at.y - drag.startCanvas.y

      const moves: MovedElement[] = []
      const landing = new Map<string, Point>()
      for (const id of drag.plan.ids) {
        const point = positionAt(drag.plan, id, dx, dy)
        if (point) {
          moves.push({ id, x: point.x, y: point.y })
          landing.set(id, point)
        }
      }
      drag.moves.length = 0
      drag.moves.push(...moves)

      index.writePositions(drag.plan.ids, (id) => landing.get(id))
      index.repaintEdges(drag.incident)
      index.repaintLines(drag.lines)
      surface.redraw(drag.incident)
      return
    }

    if (gesture.kind === "marquee") {
      drawMarquee(gesture.box, pane, gesture.startClient, { x: event.clientX, y: event.clientY })
    }

    if (gesture.kind === "lasso") {
      moveLasso(surface, gesture, event.clientX, event.clientY)
    }
  }

  const onPointerUp = (event: PointerEvent): void => {
    if (gesture.kind === "none" || event.pointerId !== gesture.pointerId) {
      return
    }
    const finished = gesture
    gesture = { kind: "none" }
    releaseCapture(pane, event.pointerId)

    if (finished.kind === "press") {
      if (finished.selectOnUp && finished.elementId) {
        handlers.setSelection(selectOnly("element", finished.elementId))
      }
      if (finished.draws) {
        plantDefaultLine(finished.draws, finished.startCanvas, handlers)
      }
      if (finished.chromeOnUp && finished.elementId) {
        handlers.chrome(finished.elementId, finished.chromeOnUp)
      }
      return
    }

    if (finished.kind === "rotate") {
      endRotate(surface, finished, handlers.commitRotate)
      return
    }

    if (finished.kind === "lineEnd" || finished.kind === "bend" || finished.kind === "draw") {
      endLineDrag(surface, finished, handlers)
      return
    }

    if (finished.kind === "drag") {
      surface.unpin()
      if (finished.moves.length > 0) {
        handlers.commitMove(finished.moves)
      }
      return
    }

    if (finished.kind === "resize") {
      dropResizeReadout(finished)
      surface.unpin()
      if (boxChanged(finished.origin, finished.box)) {
        handlers.commitResize(finished.id, finished.box)
      }
      return
    }

    if (finished.kind === "connect") {
      finished.line.remove()
      const landed = elementAt(document.elementFromPoint(event.clientX, event.clientY))
      if (landed && landed !== finished.fromId) {
        handlers.connect(finished.fromId, landed, event.altKey)
      }
      return
    }

    if (finished.kind === "lasso") {
      const loop = endLasso(surface, finished, event.clientX, event.clientY)
      if (loop) {
        applySweep(finished.intent, elementsInLoop(loop, sweepable(scene), sweepBounds))
      }
      return
    }

    finished.box.remove()
    const rect = rectBetween(finished.startCanvas, surface.toCanvas(event.clientX, event.clientY))
    // A band under 4 screen pixels is a click and keeps the selection.
    const zoom = surface.zoom()
    if (rect.width * zoom < 4 && rect.height * zoom < 4) {
      return
    }
    const hits = elementsInRect(rect, sweepable(scene), sweepBounds)

    if (finished.groups) {
      if (hits.length > 0) {
        handlers.group(hits)
      }
      return
    }

    applySweep(finished.intent, hits)
  }

  const applySweep = (intent: MarqueeIntent, hits: readonly string[]): void => {
    const selection = handlers.selection()
    handlers.setSelection(
      intent === "add"
        ? addElements(selection, hits)
        : intent === "subtract"
          ? removeElements(selection, hits)
          : selectElements(hits),
    )
  }

  const resetGesture = (): void => {
    if (gesture.kind === "none") {
      return
    }
    const pointerId = gesture.pointerId
    if (gesture.kind === "marquee") {
      gesture.box.remove()
    }
    if (gesture.kind === "lasso") {
      dropLasso(gesture)
    }
    if (gesture.kind === "connect") {
      gesture.line.remove()
    }
    if (gesture.kind === "drag") {
      const plan = gesture.plan
      index.writePositions(plan.ids, (id) => plan.origins.get(id))
      index.repaintEdges(gesture.incident)
      index.repaintLines(gesture.lines)
      surface.redraw(gesture.incident)
      surface.unpin()
    }
    if (gesture.kind === "resize") {
      dropResizeReadout(gesture)
      index.writeBox(gesture.id, gesture.origin)
      index.repaintEdges(gesture.incident)
      index.repaintLines(gesture.lines)
      surface.redraw(gesture.incident)
      surface.unpin()
    }
    if (gesture.kind === "rotate") {
      cancelRotate(surface, gesture)
    }
    if (gesture.kind === "lineEnd" || gesture.kind === "bend" || gesture.kind === "draw") {
      cancelLineDrag(surface, gesture)
    }
    gesture = { kind: "none" }
    releaseCapture(pane, pointerId)
  }

  const onPointerCancel = (event: PointerEvent): void => {
    if (gesture.kind === "none" || event.pointerId !== gesture.pointerId) {
      return
    }
    resetGesture()
  }

  const onDoubleClick = (event: MouseEvent): void => {
    if (isEditableTarget(event.target) || handlers.tool() === "pan") {
      return
    }

    const elementId = elementAt(event.target)
    if (elementId) {
      event.preventDefault()
      handlers.activate(elementId)
      return
    }

    if (handlers.tool() !== "select") {
      return
    }

    // mindmap-lod.css hides the pill below the label threshold. Skip it.
    if (bandForZoom(surface.zoom()) === "bare") {
      return
    }

    const labelId = edgeLabelAt(event.target)
    if (labelId) {
      event.preventDefault()
      handlers.activateEdge(labelId)
      return
    }

    const edgeId = edgeAt(surface.toCanvas(event.clientX, event.clientY))
    if (edgeId) {
      event.preventDefault()
      handlers.activateEdge(edgeId)
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
    const handle = handleAt(event.target)
    const elementId = elementAt(event.target)
    if (!handle || !elementId) return

    const step = event.shiftKey ? 10 : 1
    const delta =
      event.key === "ArrowLeft"
        ? { x: -step, y: 0 }
        : event.key === "ArrowRight"
          ? { x: step, y: 0 }
          : event.key === "ArrowUp"
            ? { x: 0, y: -step }
            : event.key === "ArrowDown"
              ? { x: 0, y: step }
              : null
    if (!delta) return

    if (handle === "rotate") {
      event.preventDefault()
      const direction = delta.x + delta.y < 0 ? -1 : 1
      const degrees = normalizeDeg(index.rotationOf(elementId) + direction * (event.shiftKey ? 15 : 1))
      index.writeRotation(elementId, degrees)
      const incident = index.incidentEdges([elementId])
      const lines = index.linesToRepaint([elementId])
      index.repaintEdges(incident)
      index.repaintLines(lines)
      surface.redraw(incident)
      handlers.commitRotate(elementId, degrees)
      return
    }

    if (handle !== "start" && handle !== "end" && handle !== "bend") return
    const line = index.lineOf(elementId)
    const box = index.boxOf(elementId)
    if (!line || !box) return
    event.preventDefault()
    const current = absoluteLine(line, box)
    const move = (point: Point): Point => ({ x: point.x + delta.x, y: point.y + delta.y })
    const next: AbsoluteLine =
      handle === "start"
        ? { ...current, start: move(current.start), startAt: null }
        : handle === "end"
          ? { ...current, end: move(current.end), endAt: null }
          : { ...current, bend: move(current.bend ?? midpoint(current.start, current.end)) }
    index.writeLine(elementId, next)
    const incident = index.incidentEdges([elementId])
    index.repaintEdges(incident)
    surface.redraw(incident)
    handlers.commitLine(elementId, next)
  }

  let wheelFrame = 0
  const onWheel = (): void => {
    if (gesture.kind !== "lasso") return
    cancelAnimationFrame(wheelFrame)
    wheelFrame = requestAnimationFrame(() => {
      if (gesture.kind === "lasso") moveLasso(surface, gesture, gesture.client.x, gesture.client.y)
    })
  }

  pane.addEventListener("pointerdown", onPointerDown)
  pane.addEventListener("wheel", onWheel, { passive: true })
  pane.addEventListener("pointermove", onPointerMove)
  pane.addEventListener("pointerup", onPointerUp)
  pane.addEventListener("pointercancel", onPointerCancel)
  pane.addEventListener("dblclick", onDoubleClick)
  pane.addEventListener("keydown", onKeyDown)

  return {
    uninstall: () => {
      pane.removeEventListener("pointerdown", onPointerDown)
      pane.removeEventListener("wheel", onWheel)
      cancelAnimationFrame(wheelFrame)
      pane.removeEventListener("pointermove", onPointerMove)
      pane.removeEventListener("pointerup", onPointerUp)
      pane.removeEventListener("pointercancel", onPointerCancel)
      pane.removeEventListener("dblclick", onDoubleClick)
      pane.removeEventListener("keydown", onKeyDown)
      if (gesture.kind === "marquee") {
        gesture.box.remove()
      }
      if (gesture.kind === "lasso") {
        dropLasso(gesture)
      }
      if (gesture.kind === "connect") {
        gesture.line.remove()
      }
      if (gesture.kind === "lineEnd" || gesture.kind === "bend" || gesture.kind === "draw") {
        dropOverlay(gesture)
      }
      if (gesture.kind === "resize") {
        dropResizeReadout(gesture)
      }
      if (gesture.kind === "rotate") {
        dropRotateReadout(gesture)
      }
    },
    cancel: resetGesture,
  }
}

function dropResizeReadout(drag: Extract<Gesture, { kind: "resize" }>): void {
  drag.chip.remove()
  releaseGrip(drag.grip)
}

function selectionCount(selection: Selection): number {
  return selection.elements.size + selection.edges.size
}

function sweepable(scene: Scene): readonly SceneElement[] {
  return scene.elements.filter((element) => element.kind !== "frame")
}

function openMarquee(pane: HTMLElement): HTMLElement {
  const box = document.createElement("div")
  box.style.cssText = [
    "position:absolute",
    "left:0",
    "top:0",
    "pointer-events:none",
    "border:1px solid var(--accent)",
    "background:color-mix(in oklab, var(--accent) 10%, transparent)",
    "border-radius:2px",
  ].join(";")
  pane.appendChild(box)
  return box
}

function drawMarquee(box: HTMLElement, pane: HTMLElement, from: Point, to: Point): void {
  const bounds = pane.getBoundingClientRect()
  const rect = rectBetween(
    { x: from.x - bounds.left, y: from.y - bounds.top },
    { x: to.x - bounds.left, y: to.y - bounds.top },
  )
  box.style.transform = `translate(${rect.x}px, ${rect.y}px)`
  box.style.width = `${rect.width}px`
  box.style.height = `${rect.height}px`
}

function openConnectLine(pane: HTMLElement): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg")
  svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:30"
  const line = document.createElementNS(SVG_NS, "line")
  line.setAttribute("stroke", "var(--accent)")
  line.setAttribute("stroke-width", "1.5")
  line.setAttribute("stroke-dasharray", "4 3")
  line.setAttribute("stroke-linecap", "round")
  svg.append(line)
  pane.append(svg)
  return svg
}

function drawConnectLine(svg: SVGSVGElement, from: Point, to: Point): void {
  const line = svg.firstElementChild
  if (!line) {
    return
  }
  line.setAttribute("x1", String(from.x))
  line.setAttribute("y1", String(from.y))
  line.setAttribute("x2", String(to.x))
  line.setAttribute("y2", String(to.y))
}

function anchorOf(surface: InteractionSurface, id: string): Point {
  const box = surface.index.boxOf(id)
  if (!box) {
    return { x: 0, y: 0 }
  }
  return surface.toPane({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
}

function panePoint(pane: HTMLElement, client: Point): Point {
  const bounds = pane.getBoundingClientRect()
  return { x: client.x - bounds.left, y: client.y - bounds.top }
}

function releaseCapture(pane: HTMLElement, pointerId: number): void {
  if (pane.hasPointerCapture(pointerId)) {
    pane.releasePointerCapture(pointerId)
  }
}
