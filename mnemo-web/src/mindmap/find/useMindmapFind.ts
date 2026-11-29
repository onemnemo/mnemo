import { useCallback, useEffect, useRef, useState, type RefObject } from "react"

import type { CanvasRuntime } from "../canvas/runtime"
import type { Scene } from "../model/scene"
import { focusCanvas } from "../page/route-guards"
import { findInMindmap } from "./api"
import { cameraOn, inSceneOrder, stepIndex } from "./matches"

const DEBOUNCE_MS = 150

export interface MindmapFindOptions {
  mapId: string | null
  revision: number | undefined
  scene: Scene | null
  runtime: RefObject<CanvasRuntime | null>
  pane: RefObject<HTMLElement | null>
  onReveal: (id: string) => void
}

export interface MindmapFind {
  open: boolean
  query: string
  count: number
  hits: readonly string[]
  settled: boolean
  currentId: string | null
  index: number
  opened: number
  show(): void
  close(): void
  setQuery(next: string): void
  next(): void
  previous(): void
}

export function useMindmapFind({ mapId, revision, scene, runtime, pane, onReveal }: MindmapFindOptions): MindmapFind {
  const [open, setOpen] = useState(false)
  const [opened, setOpened] = useState(0)
  const [query, setQueryState] = useState("")
  const [hits, setHits] = useState<readonly string[]>([])
  const [index, setIndex] = useState(-1)
  const [answered, setAnswered] = useState("")

  const sceneRef = useRef(scene)
  sceneRef.current = scene
  const revealRef = useRef(onReveal)
  revealRef.current = onReveal
  const hitsRef = useRef(hits)
  hitsRef.current = hits
  const indexRef = useRef(index)
  indexRef.current = index
  const fresh = useRef(false)

  const reveal = useCallback(
    (id: string) => {
      const created = runtime.current
      const box = created?.index().boxOf(id)
      if (created && box) {
        const width = pane.current?.clientWidth ?? 0
        const height = pane.current?.clientHeight ?? 0
        created.setViewport(cameraOn(box, width, height, created.viewport().zoom))
      }
      revealRef.current(id)
    },
    [pane, runtime],
  )

  const goTo = useCallback(
    (next: number) => {
      setIndex(next)
      const id = hitsRef.current[next]
      if (id !== undefined) {
        reveal(id)
      }
    },
    [reveal],
  )

  useEffect(() => {
    const text = query.trim()
    if (!open || !mapId || text.length === 0) {
      setHits([])
      setIndex(-1)
      setAnswered("")
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void findInMindmap(mapId, text, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) {
            return
          }
          const held = sceneRef.current
          const ordered = held
            ? inSceneOrder(
                result.hits.map((hit) => hit.elementId),
                held,
              )
            : []
          setHits(ordered)
          setAnswered(text)
          const wasFresh = fresh.current
          fresh.current = false
          const current = hitsRef.current[indexRef.current]
          const kept = wasFresh || current === undefined ? -1 : ordered.indexOf(current)
          if (kept >= 0) {
            setIndex(kept)
            return
          }
          if (!wasFresh) {
            setIndex(ordered.length > 0 ? Math.min(Math.max(indexRef.current, 0), ordered.length - 1) : -1)
            return
          }
          setIndex(ordered.length > 0 ? 0 : -1)
          if (ordered.length > 0) {
            reveal(ordered[0])
          }
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) {
            setHits([])
            setIndex(-1)
            setAnswered(text)
          }
        })
    }, DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, query, mapId, revision, reveal])

  const setQuery = useCallback((next: string) => {
    fresh.current = true
    setQueryState(next)
  }, [])

  // Closing unmounts the focused field. The canvas takes focus back so map keys keep working.
  const close = useCallback(() => {
    setOpen(false)
    setQueryState("")
    focusCanvas(pane.current)
  }, [pane])

  return {
    open,
    query,
    count: hits.length,
    hits,
    settled: answered === query.trim(),
    currentId: hits[index] ?? null,
    index,
    opened,
    show: useCallback(() => {
      setOpen(true)
      setOpened((n) => n + 1)
    }, []),
    close,
    setQuery,
    next: useCallback(() => goTo(stepIndex(indexRef.current, hitsRef.current.length, 1)), [goTo]),
    previous: useCallback(() => goTo(stepIndex(indexRef.current, hitsRef.current.length, -1)), [goTo]),
  }
}
