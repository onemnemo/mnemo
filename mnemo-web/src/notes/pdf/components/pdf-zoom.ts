export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 4

export type PdfZoom = "fit" | number

const WHEEL_RATE = 0.005
const WHEEL_CLAMP = 60
export const KEY_STEP = 1.25

export function clampZoom(value: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value))
}

export function wheelZoom(current: number, deltaY: number): number {
  const delta = Math.max(-WHEEL_CLAMP, Math.min(WHEEL_CLAMP, deltaY))
  return clampZoom(current * Math.exp(-delta * WHEEL_RATE))
}

export function keyZoom(current: number, key: string): PdfZoom | null {
  if (key === "=" || key === "+") return clampZoom(current * KEY_STEP)
  if (key === "-" || key === "_") return clampZoom(current / KEY_STEP)
  if (key === "0") return "fit"
  return null
}

export function zoomState(zoom: PdfZoom, scale: number): "fit" | "full" | "custom" {
  if (zoom === "fit") return "fit"
  return Math.abs(scale - 1) <= 0.005 ? "full" : "custom"
}

// Held as a page index and fraction so fixed gaps do not make the point drift.
export function anchoredScrollTop(scrollTop: number, pointer: number, gap: number, oldStep: number, newStep: number): number {
  const y = scrollTop + pointer - gap
  const index = Math.floor(y / oldStep)
  const fraction = (y - index * oldStep) / oldStep
  return (index + fraction) * newStep + gap - pointer
}

export function anchoredScrollLeft(scrollLeft: number, pointer: number, gap: number, oldWidth: number, newWidth: number): number {
  return ((scrollLeft + pointer - gap) / oldWidth) * newWidth + gap - pointer
}
