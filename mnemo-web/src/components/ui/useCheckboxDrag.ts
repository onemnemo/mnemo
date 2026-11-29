import { useCallback, useEffect, useRef } from "react"

import { restoreTextSelection, suppressTextSelection } from "@/lib/dnd/drag-select"

/** Edge band in px. */
const EDGE = 48
/** Px per frame at the very edge. */
const MAX_SPEED = 18

interface Drag {
  value: boolean
  /** Keyed by id so a list that reorders mid-drag keeps its start. */
  startId: string
  pointerId: number
  lastIndex: number
  /** Start x so sideways drift still reads the same rows. */
  x: number
  y: number
  moved: boolean
  before: ReadonlySet<string>
  scroller: HTMLElement | null
  frame: number
}

function scrollerOf(element: Element | null): HTMLElement | null {
  for (let node = element?.parentElement ?? null; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY
    if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight) return node
  }
  return null
}

// Called at release so a click that never comes cannot eat the next one.
function swallowNextClick(): void {
  const swallow = (event: MouseEvent) => event.stopPropagation()
  window.addEventListener("click", swallow, { capture: true, once: true })
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0)
}

function swallowClickOnRelease(): void {
  const end = (event: PointerEvent) => {
    window.removeEventListener("pointerup", end)
    window.removeEventListener("pointercancel", end)
    if (event.type === "pointerup") swallowNextClick()
  }
  window.addEventListener("pointerup", end)
  window.addEventListener("pointercancel", end)
}

export function useCheckboxDrag(
  ids: readonly string[],
  selected: ReadonlySet<string>,
  replace: (selected: ReadonlySet<string>) => void,
  idAttribute = "data-card-id",
) {
  const drag = useRef<Drag | null>(null)
  const anchor = useRef<string | null>(null)
  const latest = useRef({ ids, selected, replace })
  latest.current = { ids, selected, replace }

  const stop = useRef<(cancel: boolean) => void>(() => {})

  const apply = useCallback((current: Drag, index: number) => {
    const { ids: list, replace: write } = latest.current
    const start = list.indexOf(current.startId)
    if (start === -1) return
    const from = Math.min(start, index)
    const to = Math.max(start, index)
    const next = new Set(current.before)
    list.forEach((id, i) => {
      if (i < from || i > to) return
      if (current.value) next.add(id)
      else next.delete(id)
    })
    write(next)
  }, [])

  const track = useCallback(
    (clientY: number) => {
      const current = drag.current
      if (!current) return
      current.y = clientY
      const row = document.elementFromPoint(current.x, clientY)?.closest<HTMLElement>(`[${idAttribute}]`)
      const index = row ? latest.current.ids.indexOf(row.getAttribute(idAttribute) ?? "") : -1
      if (index === -1 || index === current.lastIndex) return
      current.moved = true
      current.lastIndex = index
      apply(current, index)
    },
    [apply, idAttribute],
  )

  const autoScroll = useCallback(() => {
    const current = drag.current
    if (!current) return
    current.frame = requestAnimationFrame(autoScroll)
    const scroller = current.scroller
    if (!scroller || !current.moved) return
    const box = scroller.getBoundingClientRect()
    const above = box.top + EDGE - current.y
    const below = current.y - (box.bottom - EDGE)
    const step = above > 0 ? -above : below > 0 ? below : 0
    if (step === 0) return
    scroller.scrollTop += Math.max(-MAX_SPEED, Math.min(MAX_SPEED, (step / EDGE) * MAX_SPEED))
    // Rows move under a still pointer so the row under it is read again.
    track(Math.max(box.top + 1, Math.min(box.bottom - 1, current.y)))
  }, [track])

  const onPointerMove = useCallback(
    (event: PointerEvent) => {
      if (!drag.current || event.pointerId !== drag.current.pointerId) return
      event.preventDefault()
      track(event.clientY)
    },
    [track],
  )
  const onPointerUp = useCallback((event: PointerEvent) => {
    if (event.pointerId === drag.current?.pointerId) stop.current(false)
  }, [])
  const onKeyDown = useCallback((event: KeyboardEvent) => {
    if (event.key !== "Escape" || !drag.current) return
    event.preventDefault()
    event.stopPropagation()
    stop.current(true)
  }, [])

  stop.current = (cancel) => {
    const current = drag.current
    drag.current = null
    window.removeEventListener("pointermove", onPointerMove)
    window.removeEventListener("pointerup", onPointerUp)
    window.removeEventListener("pointercancel", onPointerUp)
    window.removeEventListener("keydown", onKeyDown, true)
    restoreTextSelection()
    if (!current) return
    cancelAnimationFrame(current.frame)
    if (cancel) {
      latest.current.replace(current.before)
      // Escape comes while the pointer is still down so the click arrives with the release.
      swallowClickOnRelease()
    } else if (current.moved) swallowNextClick()
  }

  useEffect(() => () => stop.current(false), [])

  return useCallback(
    (event: React.PointerEvent) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey) return
      const strip = (event.target as Element).closest("[data-row-check]")
      const id = strip?.closest<HTMLElement>(`[${idAttribute}]`)?.getAttribute(idAttribute)
      const { ids: list, selected: current, replace: write } = latest.current
      const index = id ? list.indexOf(id) : -1
      if (!id || index === -1) return
      const value = !current.has(id)
      // A press that never saw its release must not block the next one.
      if (drag.current) {
        if (event.pointerId !== drag.current.pointerId) return
        stop.current(false)
      }

      const from = anchor.current === null ? -1 : list.indexOf(anchor.current)
      if (event.shiftKey && from !== -1) {
        // The click is swallowed so it does not toggle the box back.
        event.preventDefault()
        const next = new Set(current)
        for (let i = Math.min(from, index); i <= Math.max(from, index); i++) {
          if (value) next.add(list[i])
          else next.delete(list[i])
        }
        write(next)
        anchor.current = id
        // The click arrives with the release however long the press is held.
        swallowClickOnRelease()
        return
      }

      anchor.current = id
      drag.current = {
        value,
        startId: id,
        pointerId: event.pointerId,
        lastIndex: index,
        x: event.clientX,
        y: event.clientY,
        moved: false,
        before: new Set(current),
        scroller: scrollerOf(strip ?? null),
        frame: 0,
      }
      suppressTextSelection()
      window.addEventListener("pointermove", onPointerMove)
      window.addEventListener("pointerup", onPointerUp)
      window.addEventListener("pointercancel", onPointerUp)
      window.addEventListener("keydown", onKeyDown, true)
      drag.current.frame = requestAnimationFrame(autoScroll)
    },
    [autoScroll, idAttribute, onKeyDown, onPointerMove, onPointerUp],
  )
}
