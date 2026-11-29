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
}

export interface ResizeGuide extends Footprint {
  x: number
  picked: boolean
}

export interface ResizePreview {
  width: number
  height: number
  shiftX: number
  guides: ResizeGuide[]
  picked: WidgetSizeDto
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
  tileX: number
  boardWidth: number
  cellWidth: number
  original: WidgetSizeDto
  picked: WidgetSizeDto
  footprints: Footprint[]
}

// Escape is caught in the capture phase before the page ends the edit session.
export function useTileResize({ instanceId, size, sizes, columnCount, onResize }: Options) {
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
    }
    end()
  }, [end, instanceId, onResize])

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
        tileLeft: box.left,
        tileTop: box.top,
        tileX: box.left - boardBox.left,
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
    },
    [instanceId, onResize, size, sizes],
  )

  return {
    resizing: preview !== null,
    preview,
    handleProps: { onPointerDown, onPointerMove, onPointerUp: finish, onLostPointerCapture: finish, onPointerCancel: end, onKeyDown },
  }
}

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
