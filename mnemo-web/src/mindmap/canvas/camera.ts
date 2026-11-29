import { MAX_SCALE, MIN_SCALE } from '../model/scene'
import type { Viewport } from '../model/scene'

// Exponential because zoom composes multiplicatively and one notch feels the same at any zoom.
export const WHEEL_ZOOM_SENSITIVITY = 0.002

export const ZOOM_STEP = 1.25

export function clampZoom(zoom: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, zoom))
}

// The reverse order only matches the camera at zoom 1.0.
export function worldTransform(v: Viewport): string {
  return `translate(${-v.x * v.zoom}px, ${-v.y * v.zoom}px) scale(${v.zoom})`
}

// A canvas-sized SVG under a transformed ancestor costs a frame on every pan.
export function svgCameraTransform(v: Viewport): string {
  return `translate(${-v.x * v.zoom}, ${-v.y * v.zoom}) scale(${v.zoom})`
}

export function panBy(v: Viewport, dxClient: number, dyClient: number): Viewport {
  return { x: v.x - dxClient / v.zoom, y: v.y - dyClient / v.zoom, zoom: v.zoom }
}

export function zoomAt(v: Viewport, deltaY: number, offsetX: number, offsetY: number): Viewport {
  const zoom = clampZoom(v.zoom * Math.exp(-deltaY * WHEEL_ZOOM_SENSITIVITY))
  if (zoom === v.zoom) return v
  return {
    x: v.x + offsetX / v.zoom - offsetX / zoom,
    y: v.y + offsetY / v.zoom - offsetY / zoom,
    zoom,
  }
}
