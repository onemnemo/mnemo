import { useCallback, useEffect, useRef, useState } from "react"
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react"

import type { WidgetSizeDto } from "@/api/types"

import { cellWidthFor } from "../layout/metrics"
import { sameSize } from "../widgets/manifest"
import { clampToFootprints, footprintsOf, sizeInPixels, snapSize, stepSize, type Footprint } from "./resize"

interface Options {
  instanceId: string
  size: WidgetSizeDto
  sizes: readonly WidgetSizeDto[]
  columnCount: number
  onResize: (instanceId: string, size: WidgetSizeDto) => void
  /** A resize that is finished: the pointer released on a new size, or one keyboard step. */
  onCommit?: (instanceId: string, size: WidgetSizeDto) => void
}

/** One allowed size as an outline anchored at the tile's top left. `x` is its shift off the board edge. */
export interface ResizeGuide extends Footprint {
  x: number
  picked: boolean
}

/** What the tile draws while the corner is held. */
export interface ResizePreview {
  /** The tile's own box, following the pointer. */
  width: number
  height: number
  /** How far the box is moved left so it stays on the board. Zero or negative. */
  shiftX: number
  guides: ResizeGuide[]
  picked: WidgetSizeDto
  /** The pointer, relative to the tile's top left as it was when the gesture began. */
  pointerX: number
  pointerY: number
}

interface Gesture {
  startX: number
  startY: number
  startWidth: number
  startHeight: number
  tileLeft: number
  tileTop: number
  /** The tile's left edge inside the board, for keeping a grown tile on it. */
  tileX: number
  boardWidth: number
  cellWidth: number
  original: WidgetSizeDto
  picked: WidgetSizeDto
  footprints: Footprint[]
}

/**
 * The corner resize gesture.
 *
 * The tile follows the pointer freely and the draft is not touched until release, which picks the
 * allowed size closest to the box the pointer made. Escape and a cancelled pointer therefore have
 * nothing to put back. Escape is caught in the capture phase, ahead of the page's own handler that
 * would end the whole edit session.
 */
export function useTileResize({ instanceId, size, sizes, columnCount, onResize, onCommit }: Options) {
  const [preview, setPreview] = useState<ResizePreview | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const stopListening = useRef<(() => void) | null>(null)

  const end = useCallback(() => {
    stopListening.current?.()
    stopListening.current = null
    gesture.current = null
    setPreview(null)
  }, [])

  useEffect(() => end, [end])

  const finish = useCallback(() => {
    const active = gesture.current
    if (active && !sameSize(active.picked, active.original)) {
      onResize(instanceId, active.picked)
      onCommit?.(instanceId, active.picked)
    }
    end()
  }, [end, instanceId, onCommit, onResize])

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()

      const handle = event.currentTarget
      const tile = handle.closest("[data-tile]")
      const board = handle.closest("[data-board]")
      if (!tile || !board) return
      const box = tile.getBoundingClientRect()
      const boardBox = board.getBoundingClientRect()
      handle.setPointerCapture?.(event.pointerId)

      const cellWidth = cellWidthFor(board.clientWidth, columnCount)
      const active: Gesture = {
        startX: event.clientX,
        startY: event.clientY,
        startWidth: box.width,
        startHeight: box.height,
        tileLeft: box.left ?? 0,
        tileTop: box.top ?? 0,
        tileX: (box.left ?? 0) - (boardBox.left ?? 0),
        boardWidth: board.clientWidth,
        cellWidth,
        original: size,
        picked: size,
        footprints: footprintsOf(sizes, cellWidth, columnCount),
      }
      gesture.current = active

      const onEscape = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key !== "Escape") return
        keyEvent.preventDefault()
        keyEvent.stopPropagation()
        end()
      }
      window.addEventListener("keydown", onEscape, true)
      stopListening.current = () => window.removeEventListener("keydown", onEscape, true)

      setPreview(previewFor(active, event.clientX, event.clientY, columnCount, sizes))
    },
    [columnCount, end, size, sizes],
  )

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const active = gesture.current
      if (!active) return
      setPreview(previewFor(active, event.clientX, event.clientY, columnCount, sizes))
    },
    [columnCount, sizes],
  )

  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.altKey) return
      const direction =
        event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0
      if (direction === 0) return
      event.preventDefault()
      const next = stepSize(sizes, size, direction)
      if (sameSize(next, size)) return
      onResize(instanceId, next)
      onCommit?.(instanceId, next)
    },
    [instanceId, onCommit, onResize, size, sizes],
  )

  return {
    resizing: preview !== null,
    preview,
    handleProps: { onPointerDown, onPointerMove, onPointerUp: finish, onLostPointerCapture: finish, onPointerCancel: end, onKeyDown },
  }
}

/** Updates the pick for a pointer position and returns what to draw. */
function previewFor(
  active: Gesture,
  clientX: number,
  clientY: number,
  columnCount: number,
  sizes: readonly WidgetSizeDto[],
): ResizePreview {
  const want = clampToFootprints(
    { width: active.startWidth + clientX - active.startX, height: active.startHeight + clientY - active.startY },
    active.footprints,
  )
  active.picked = snapSize(sizes, active.picked, want, active.cellWidth, columnCount)

  // A grown tile that would run off the board moves left, which is what the board does with it.
  const shiftOf = (width: number) => Math.min(0, active.boardWidth - active.tileX - width)
  const pickedBox = sizeInPixels(active.picked, active.cellWidth, columnCount)
  const guides = active.footprints.map((f) => ({
    ...f,
    x: shiftOf(f.width),
    picked: f.width === pickedBox.width && f.height === pickedBox.height,
  }))

  return {
    width: want.width,
    height: want.height,
    shiftX: shiftOf(want.width),
    guides,
    picked: active.picked,
    pointerX: clientX - active.tileLeft,
    pointerY: clientY - active.tileTop,
  }
}
