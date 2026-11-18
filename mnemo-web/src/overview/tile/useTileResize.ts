import { useCallback, useEffect, useRef, useState } from "react"
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react"

import type { WidgetSizeDto } from "@/api/types"

import { cellWidthFor } from "../layout/metrics"
import { sameSize } from "../widgets/manifest"
import { snapSize, stepSize } from "./resize"

interface Options {
  instanceId: string
  size: WidgetSizeDto
  sizes: readonly WidgetSizeDto[]
  columnCount: number
  onResize: (instanceId: string, size: WidgetSizeDto) => void
  /** A resize that is finished: the pointer released on a new size, or one keyboard step. */
  onCommit?: (instanceId: string, size: WidgetSizeDto) => void
}

interface Gesture {
  startX: number
  startY: number
  startWidth: number
  startHeight: number
  cellWidth: number
  original: WidgetSizeDto
  applied: WidgetSizeDto
}

/**
 * The corner resize gesture.
 *
 * The draft is resized as the pointer moves, so the tile and the tiles around it show the size the
 * pointer would commit and release keeps it. Escape and a cancelled pointer put the original size
 * back. Escape is caught in the capture phase, ahead of the page's own handler that would end the
 * whole edit session.
 */
export function useTileResize({ instanceId, size, sizes, columnCount, onResize, onCommit }: Options) {
  const [resizing, setResizing] = useState(false)
  const gesture = useRef<Gesture | null>(null)
  const stopListening = useRef<(() => void) | null>(null)

  const end = useCallback(() => {
    stopListening.current?.()
    stopListening.current = null
    gesture.current = null
    setResizing(false)
  }, [])

  useEffect(() => end, [end])

  const finish = useCallback(() => {
    const active = gesture.current
    if (active && !sameSize(active.applied, active.original)) onCommit?.(instanceId, active.applied)
    end()
  }, [end, instanceId, onCommit])

  const cancel = useCallback(() => {
    const active = gesture.current
    if (active && !sameSize(active.applied, active.original)) onResize(instanceId, active.original)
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
      handle.setPointerCapture?.(event.pointerId)

      gesture.current = {
        startX: event.clientX,
        startY: event.clientY,
        startWidth: box.width,
        startHeight: box.height,
        cellWidth: cellWidthFor(board.clientWidth, columnCount),
        original: size,
        applied: size,
      }
      setResizing(true)

      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key !== "Escape") return
        keyEvent.preventDefault()
        keyEvent.stopPropagation()
        cancel()
      }
      window.addEventListener("keydown", onKeyDown, true)
      stopListening.current = () => window.removeEventListener("keydown", onKeyDown, true)
    },
    [cancel, columnCount, size],
  )

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const active = gesture.current
      if (!active) return
      const want = {
        width: active.startWidth + event.clientX - active.startX,
        height: active.startHeight + event.clientY - active.startY,
      }
      const next = snapSize(sizes, active.applied, want, active.cellWidth, columnCount)
      if (sameSize(next, active.applied)) return
      active.applied = next
      onResize(instanceId, next)
    },
    [columnCount, instanceId, onResize, sizes],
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

  return { resizing, handleProps: { onPointerDown, onPointerMove, onPointerUp: finish, onLostPointerCapture: finish, onPointerCancel: cancel, onKeyDown } }
}
