
import { resizeLineOps } from "../edit/line-ops"
import type { CanvasImageContent } from "../model/document"
import { op, type MindmapOp } from "../model/ops"
import type { Point, Scene, SceneElement } from "../model/scene"
import { centreOf, rotateVector } from "../scene/element-geometry"

export interface Box {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export function isImageSlot(element: SceneElement | null | undefined): element is SceneElement {
  return (
    element?.kind === "image" &&
    element.content.$type === "canvasImage" &&
    !(element.content as CanvasImageContent).assetId
  )
}

export function slotAt(scene: Scene, point: Point): SceneElement | null {
  for (let index = scene.elements.length - 1; index >= 0; index -= 1) {
    const element = scene.elements[index]
    if (element.kind === "frame" || element.line || !contains(element, point)) {
      continue
    }
    return isImageSlot(element) ? element : null
  }
  return null
}

function contains(element: SceneElement, point: Point): boolean {
  const centre = centreOf(element)
  const local = rotateVector(point.x - centre.x, point.y - centre.y, -(element.rotation ?? 0))
  return Math.abs(local.x) <= element.width / 2 && Math.abs(local.y) <= element.height / 2
}

export function refitImage(
  scene: Scene,
  id: string,
  content: CanvasImageContent,
  size: readonly [number, number],
): { ops: MindmapOp[]; box: Box } | null {
  const element = scene.elements.find((candidate) => candidate.id === id)
  if (!element || element.kind !== "image") {
    return null
  }
  const [width, height] = size
  const box: Box = {
    x: Math.round(element.x + element.width / 2 - width / 2),
    y: Math.round(element.y + element.height / 2 - height / 2),
    width,
    height,
  }
  const ops: MindmapOp[] = [op.set(id, { content, wh: [width, height] })]
  if (box.x !== Math.round(element.x) || box.y !== Math.round(element.y)) {
    ops.push(op.moveTo(id, box.x, box.y))
  }
  ops.push(...resizeLineOps(scene, id, box))
  return { ops, box }
}

export function croppedSize(width: number, aspect: number): [number, number] {
  return [Math.round(width), Math.max(1, Math.round(width / aspect))]
}
