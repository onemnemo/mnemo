import { restoreTextSelection, suppressTextSelection } from "@/lib/dnd/drag-select"

// The cursor is held on the body because the strip's own cursor stops applying once the pointer leaves it.

export type ResizeGrowth = "left" | "right"

export function widthFromPointer(anchor: number, clientX: number, growth: ResizeGrowth): number {
  return growth === "left" ? anchor - clientX : clientX - anchor
}

export const RESIZE_KEYBOARD_STEP = 16

export function widthFromArrowKey(
  key: string,
  width: number,
  growth: ResizeGrowth,
  step: number = RESIZE_KEYBOARD_STEP,
): number | null {
  const sign = growth === "left" ? 1 : -1
  if (key === "ArrowLeft") return width + sign * step
  if (key === "ArrowRight") return width - sign * step
  return null
}

export interface EdgeResizeOptions {
  readonly anchor: number
  readonly growth: ResizeGrowth
  readonly onWidth: (width: number) => void
}

// Returned so an unmount mid-gesture can end the drag the same way a pointerup does.
export function startEdgeResize({ anchor, growth, onWidth }: EdgeResizeOptions): () => void {
  const move = (event: PointerEvent) => onWidth(widthFromPointer(anchor, event.clientX, growth))
  const stop = () => {
    window.removeEventListener("pointermove", move)
    window.removeEventListener("pointerup", stop)
    document.body.style.cursor = ""
    restoreTextSelection()
  }

  document.body.style.cursor = "col-resize"
  suppressTextSelection()
  window.addEventListener("pointermove", move)
  window.addEventListener("pointerup", stop)
  return stop
}
