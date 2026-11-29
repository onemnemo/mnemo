import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { flushSync } from "react-dom"
import * as pdfjs from "pdfjs-dist"
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist"
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"

import { cn } from "@/lib/utils"

import { anchoredScrollLeft, anchoredScrollTop, clampZoom, keyZoom, wheelZoom, type PdfZoom } from "./pdf-zoom"

// Bundled worker since the host origin would block a remote script.
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const GAP = 20

const PX_PER_PT = 96 / 72

const PRERENDER_MARGIN = "600px"

// Sheets draw at least twice CSS size so small type stays legible.
const MIN_DENSITY = 2
const MAX_DENSITY = 3

// Stops a deep zoom from allocating a bitmap the browser would refuse.
const MAX_CANVAS_SIDE = 8192

export type { PdfZoom }

export interface PdfPreviewHandle {
  goTo: (index: number) => void
}

export function PdfPreview({
  data,
  zoom,
  onZoom,
  onScale,
  handleRef,
  onLoaded,
  onView,
  onError,
}: {
  data: ArrayBuffer | null
  zoom: PdfZoom
  onZoom: (zoom: PdfZoom) => void
  onScale?: (scale: number) => void
  handleRef?: RefObject<PdfPreviewHandle | null>
  onLoaded: (pageCount: number) => void
  onView: (index: number) => void
  onError: () => void
}) {
  const paneRef = useRef<HTMLDivElement | null>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  // Every sheet is drawn to this size so a stack stays a stack.
  const [sheet, setSheet] = useState({ w: 0, h: 0 })
  const [box, setBox] = useState({ w: 0, h: 0 })

  // Refs stop a caller that re-creates its handlers from reloading the document.
  const callbacks = useRef({ onLoaded, onView, onError, onZoom, onScale })
  callbacks.current = { onLoaded, onView, onError, onZoom, onScale }

  useEffect(() => {
    let cancelled = false
    let task: ReturnType<typeof pdfjs.getDocument> | null = null

    void (async () => {
      if (!data) {
        setDoc(null)
        return
      }
      try {
        // Cloned since getDocument takes the buffer and would detach the caller copy.
        task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) })
        const loaded = await task.promise
        // Cleanup has already destroyed the task and its document.
        if (cancelled) return
        const first = await loaded.getPage(1)
        const viewport = first.getViewport({ scale: PX_PER_PT })
        setSheet({ w: viewport.width, h: viewport.height })
        setDoc(loaded)
        callbacks.current.onLoaded(loaded.numPages)
      } catch {
        if (!cancelled) callbacks.current.onError()
      }
    })()

    return () => {
      cancelled = true
      void task?.destroy().catch(() => undefined)
    }
  }, [data])

  useLayoutEffect(() => {
    const el = paneRef.current
    if (!el) return
    // Measured here too since the observer's first callback arrives a frame late.
    setBox({ w: el.clientWidth, h: el.clientHeight })
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) =>
      setBox({ w: entry.contentRect.width, h: entry.contentRect.height }),
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const fit =
    sheet.w > 0 && box.w > 0
      ? Math.max(0.15, Math.min((box.w - GAP * 2) / sheet.w, (box.h - GAP * 2) / sheet.h))
      : 1
  const factor = zoom === "fit" ? fit : clampZoom(zoom)
  const width = sheet.w * factor
  const height = sheet.h * factor
  const step = height + GAP

  const factorRef = useRef(factor)
  factorRef.current = factor
  useEffect(() => {
    callbacks.current.onScale?.(factor)
  }, [factor])

  const zoomTo = (next: PdfZoom, px: number, py: number) => {
    const el = paneRef.current
    if (!el) return
    if (next === "fit") {
      flushSync(() => callbacks.current.onZoom("fit"))
      return
    }
    const current = factorRef.current
    if (next === current) return
    const oldWidth = sheet.w * current
    const oldStep = sheet.h * current + GAP
    const { scrollLeft, scrollTop } = el
    factorRef.current = next
    flushSync(() => callbacks.current.onZoom(next))
    el.scrollLeft = anchoredScrollLeft(scrollLeft, px, GAP, oldWidth, sheet.w * next)
    el.scrollTop = anchoredScrollTop(scrollTop, py, GAP, oldStep, sheet.h * next + GAP)
  }
  const zoomToRef = useRef(zoomTo)
  zoomToRef.current = zoomTo

  // A trackpad pinch arrives as Ctrl+wheel and is claimed here so app zoom never sees it.
  useEffect(() => {
    const el = paneRef.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      const rect = el.getBoundingClientRect()
      zoomToRef.current(wheelZoom(factorRef.current, event.deltaY), event.clientX - rect.left, event.clientY - rect.top)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])

  const [grabbing, setGrabbing] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const panning = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const canPan = zoom !== "fit" && overflowing

  useLayoutEffect(() => {
    const el = paneRef.current
    if (el) setOverflowing(el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
  }, [factor, box, doc, sheet])

  const stepRef = useRef(step)
  stepRef.current = step
  useEffect(() => {
    if (!handleRef) return
    handleRef.current = {
      goTo: (index) => paneRef.current?.scrollTo({ top: index * stepRef.current, behavior: "smooth" }),
    }
    return () => {
      handleRef.current = null
    }
  }, [handleRef])

  return (
    <div
      ref={paneRef}
      onPointerDown={(event) => {
        const el = paneRef.current
        if (!canPan || !el || event.button !== 0) return
        const rect = el.getBoundingClientRect()
        // A press on the scrollbar belongs to the scrollbar.
        if (event.clientX - rect.left >= el.clientWidth || event.clientY - rect.top >= el.clientHeight) return
        panning.current = { x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop }
        el.setPointerCapture(event.pointerId)
        setGrabbing(true)
      }}
      onPointerMove={(event) => {
        const el = paneRef.current
        const start = panning.current
        if (!el || !start) return
        el.scrollLeft = start.left - (event.clientX - start.x)
        el.scrollTop = start.top - (event.clientY - start.y)
      }}
      onPointerUp={() => {
        panning.current = null
        setGrabbing(false)
      }}
      onPointerCancel={() => {
        panning.current = null
        setGrabbing(false)
      }}
      tabIndex={0}
      onKeyDown={(event) => {
        const el = paneRef.current
        if (!el || !(event.ctrlKey || event.metaKey) || event.altKey) return
        const next = keyZoom(factorRef.current, event.key)
        if (next === null) return
        event.preventDefault()
        zoomTo(next, el.clientWidth / 2, el.clientHeight / 2)
      }}
      onScroll={() => {
        const el = paneRef.current
        if (!el || !doc || step <= 0) return
        callbacks.current.onView(Math.max(0, Math.min(doc.numPages - 1, Math.round(el.scrollTop / step))))
      }}
      className={cn(
        // No scroll anchoring so a re-render never moves the position.
        "scroll-thin min-h-0 flex-1 overflow-auto outline-none [overflow-anchor:none]",
        canPan && (grabbing ? "cursor-grabbing select-none" : "cursor-grab"),
      )}
    >
      <div className="flex min-h-full w-max min-w-full flex-col items-center justify-center" style={{ gap: GAP, padding: GAP }}>
        {doc && width > 0
          ? Array.from({ length: doc.numPages }, (_, index) => (
              <Sheet
                key={index}
                doc={doc}
                pageNumber={index + 1}
                width={width}
                height={height}
                root={paneRef.current}
                onError={onError}
              />
            ))
          : null}
      </div>
    </div>
  )
}

function Sheet({
  doc,
  pageNumber,
  width,
  height,
  root,
  onError,
}: {
  doc: PDFDocumentProxy
  pageNumber: number
  width: number
  height: number
  root: HTMLElement | null
  onError: () => void
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  // Page one is drawn at once because the observer may not fire while the window is hidden.
  const [near, setNear] = useState(pageNumber === 1)

  useEffect(() => {
    const host = hostRef.current
    if (!host || typeof IntersectionObserver === "undefined") {
      setNear(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setNear(true)
      },
      { root, rootMargin: PRERENDER_MARGIN },
    )
    observer.observe(host)
    return () => observer.disconnect()
  }, [root])

  useEffect(() => {
    if (!near || width <= 0) return
    let cancelled = false
    let task: RenderTask | null = null

    void (async () => {
      try {
        const page = await doc.getPage(pageNumber)
        const canvas = canvasRef.current
        const context = canvas?.getContext("2d")
        if (cancelled || !canvas || !context) return

        const density = Math.min(Math.max(window.devicePixelRatio || 1, MIN_DENSITY), MAX_DENSITY)
        const unscaled = page.getViewport({ scale: 1 })
        const base = width / unscaled.width
        const capped = Math.min(density, MAX_CANVAS_SIDE / (base * Math.max(unscaled.width, unscaled.height)))
        const viewport = page.getViewport({ scale: base * capped })
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)

        task = page.render({ canvas, canvasContext: context, viewport })
        await task.promise
      } catch (error) {
        // A superseded render throws RenderingCancelledException and is not shown.
        if (!cancelled && !isCancellation(error)) onError()
      }
    })()

    return () => {
      cancelled = true
      task?.cancel()
    }
    // onError is stable enough not to drive a re-render of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, pageNumber, width, near])

  return (
    <div
      ref={hostRef}
      style={{
        width,
        height,
        boxShadow: "0 1px 2px rgb(0 0 0 / 0.14), 0 8px 24px rgb(0 0 0 / 0.12)",
      }}
      className="relative shrink-0 overflow-hidden bg-white"
    >
      <canvas ref={canvasRef} className="block size-full" />
    </div>
  )
}

function isCancellation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: string }).name === "RenderingCancelledException"
  )
}
