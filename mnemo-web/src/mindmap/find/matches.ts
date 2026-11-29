import type { ElementBox } from "../canvas/edge-paths"
import { MAX_SCALE, type Scene, type Viewport } from "../model/scene"

export const READABLE_ZOOM = 1

export function inSceneOrder(hitIds: Iterable<string>, scene: Scene): string[] {
  const wanted = new Set(hitIds)
  if (wanted.size === 0) {
    return []
  }
  const ordered: string[] = []
  for (const element of scene.elements) {
    if (wanted.has(element.id)) {
      ordered.push(element.id)
    }
  }
  return ordered
}

export function stepIndex(index: number, count: number, direction: 1 | -1): number {
  if (count <= 0) {
    return -1
  }
  if (index < 0) {
    return direction === 1 ? 0 : count - 1
  }
  return (index + direction + count) % count
}

export function cameraOn(box: ElementBox, paneWidth: number, paneHeight: number, zoom: number): Viewport {
  const next = Math.min(MAX_SCALE, Math.max(zoom, READABLE_ZOOM))
  return {
    zoom: next,
    x: box.x + box.width / 2 - paneWidth / (2 * next),
    y: box.y + box.height / 2 - paneHeight / (2 * next),
  }
}
