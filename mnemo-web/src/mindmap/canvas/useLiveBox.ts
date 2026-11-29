import { useCallback, useLayoutEffect, useRef } from "react"

import type { SceneElement } from "../model/scene"
import type { ElementBox } from "./edge-paths"
import { isAutoSized, liveBodyOf, measureFor, type LiveLabel } from "./live-box"

// The box is only remeasured on commit. The field grows itself while typing.
function grow(node: HTMLTextAreaElement): void {
  node.style.height = "0px"
  node.style.height = `${node.scrollHeight}px`
}

export type LiveResize = (field: HTMLElement, live: LiveLabel) => void

// Only a box still sized from its text changes. A hand size takes priority at commit.
export function useLiveBox(element: SceneElement, onResize?: (id: string, box: ElementBox) => void): LiveResize {
  const host = useRef<HTMLElement | null>(null)
  const auto = useRef(false)
  const last = useRef<{ width: number; height: number } | null>(null)
  const opened = useRef(element)
  opened.current = element
  const report = useRef(onResize)
  report.current = onResize

  // Layout effect so the revert runs before React writes the host's props.
  useLayoutEffect(() => {
    const box = host.current
    return () => {
      // Escape leaves the document untouched so React writes no size.
      if (box && auto.current) {
        const { id, x, y, width, height } = opened.current
        box.style.width = `${width}px`
        box.style.height = `${height}px`
        report.current?.(id, { x, y, width, height })
      }
    }
  }, [])

  return useCallback((field: HTMLElement, live: LiveLabel) => {
    if (!host.current) {
      host.current = field.closest<HTMLElement>(".mm-node")
      auto.current = isAutoSized(opened.current)
    }
    const box = host.current
    if (!box || !auto.current) {
      // Without a growing box only the field can grow.
      if (field instanceof HTMLTextAreaElement) {
        grow(field)
      }
      return
    }

    // Width first so the field re-wraps at the width the box is keeping.
    const measured = measureFor(opened.current, live)
    box.style.width = `${measured.width}px`

    // Height comes after width since a measurement taken before the width changes is one keystroke stale.
    if (field instanceof HTMLTextAreaElement) {
      grow(field)
    }
    const height =
      liveBodyOf(opened.current, live) === "label"
        ? field.scrollHeight + opened.current.padding.y * 2
        : measured.height
    box.style.height = `${height}px`

    // Branches are told only when the box moved.
    if (last.current?.width === measured.width && last.current?.height === height) {
      return
    }
    last.current = { width: measured.width, height }

    report.current?.(opened.current.id, {
      x: opened.current.x,
      y: opened.current.y,
      width: measured.width,
      height,
    })
  }, [])
}
