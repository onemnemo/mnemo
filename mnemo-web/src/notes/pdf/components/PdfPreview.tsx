import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { flushSync } from "react-dom"
import * as pdfjs from "pdfjs-dist"
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist"
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"

import { cn } from "@/lib/utils"

import { anchoredScrollLeft, anchoredScrollTop, clampZoom, keyZoom, wheelZoom, type PdfZoom } from "./pdf-zoom"

// Bundled worker, no CDN: the artifact is offline and the strict host origin would block a remote
// script anyway.
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

/** The gutter around and between sheets. Also the slack the fit scale has to leave for itself. */
const GAP = 20

/** PDF pages are measured in points; the browser draws in CSS pixels. */
const PX_PER_PT = 96 / 72

/** How far outside the pane a sheet starts drawing, so scrolling lands on a rendered page. */
const PRERENDER_MARGIN = "600px"

/**
 * How many device pixels a sheet is drawn to per CSS pixel.
 *
 * The floor is the point of it. A whole A4 page inside this dialog lands around 400 px wide,
 * barely half its natural size, so 11 pt body text is about seven pixels tall. Rasterized at
 * one device pixel each it is a grey smear, and no display density fixes that because the
 * problem is the page being minified, not the screen. Drawing to twice the CSS size and
 * letting the browser filter it back down is what makes small type resolve.
 *
 * The ceiling keeps a full-size sheet on a high-density display from allocating far more
 * canvas than it can show.
 */
const MIN_DENSITY = 2
const MAX_DENSITY = 3

/** The longest canvas side drawn, so a deep zoom does not allocate a bitmap the browser would refuse. */
const MAX_CANVAS_SIDE = 8192

export type { PdfZoom }

/** Lets the pager drive the scroll without the pane's ref leaving this file. */
export interface PdfPreviewHandle {
  goTo: (index: number) => void
}

/**
 * The document, laid out as a scrolling stack of sheets rather than one page at a time: paging with
 * arrows through something you cannot scroll is the one thing a PDF viewer never asks of you.
 *
 * Fit shows a whole page: where the breaks fall, how the margins sit. 100% shows the type at the
 * size it will print. Ctrl+wheel and pinch zoom in between around the pointer, and a drag pans.
 */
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
  /** The scale the sheets are drawn at, 1 being natural size. */
  onScale?: (scale: number) => void
  handleRef?: RefObject<PdfPreviewHandle | null>
  /** Reports the page count up so the status line and the pager can bound themselves. */
  onLoaded: (pageCount: number) => void
  /** The page the scroll position is on, zero-based. */
  onView: (index: number) => void
  onError: () => void
}) {
  const paneRef = useRef<HTMLDivElement | null>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  // The first page at 100%, in CSS pixels. Every sheet is drawn to this so a stack stays a stack.
  const [sheet, setSheet] = useState({ w: 0, h: 0 })
  const [box, setBox] = useState({ w: 0, h: 0 })

  // Held in refs so a caller that re-creates its handlers each render does not reload the document.
  const callbacks = useRef({ onLoaded, onView, onError, onZoom, onScale })
  callbacks.current = { onLoaded, onView, onError, onZoom, onScale }

  // Load (or replace) the document whenever the bytes change.
  useEffect(() => {
    let cancelled = false
    let task: ReturnType<typeof pdfjs.getDocument> | null = null

    void (async () => {
      if (!data) {
        setDoc(null)
        return
      }
      try {
        // Clone: getDocument takes ownership of the buffer and would detach the caller's copy,
        // which is still needed if the same bytes are handed to a second viewer.
        task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) })
        const loaded = await task.promise
        // The cleanup below has already torn the task down, and with it this document.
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
      // Destroying the loading task tears the document down with it.
      void task?.destroy().catch(() => undefined)
    }
  }, [data])

  useLayoutEffect(() => {
    const el = paneRef.current
    if (!el) return
    // Measured here as well as observed: the observer's first callback arrives with the next frame,
    // and a page drawn at the fallback scale for one frame reads as the dialog opening at the wrong
    // size and correcting itself.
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

  // Zooms to `next` keeping the point at (px, py) in the pane where it is.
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

  // A trackpad pinch arrives as Ctrl+wheel. Claimed here so the app's page zoom never sees it.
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

  // A drag pans once the page is bigger than the pane.
  const [grabbing, setGrabbing] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const panning = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const canPan = zoom !== "fit" && overflowing

  useLayoutEffect(() => {
    const el = paneRef.current
    if (el) setOverflowing(el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
  }, [factor, box, doc, sheet])

  // The pager scrolls the stack; the stack, not the pager, is what says which page you are on.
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
        // No snapping and no scroll anchoring: a re-render must never move the user's position.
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

/**
 * One page. Blank paper until it comes near the pane, so a long note costs a rasterization per page
 * you actually look at rather than one per page it has.
 */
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
  // Page one is at the top of the stack, so it is in view the moment the document loads. Drawing it
  // without waiting to be told keeps the first sheet off the observer's first callback, which is a
  // frame away at best and never arrives at all while the window is not compositing.
  const [near, setNear] = useState(pageNumber === 1)

  useEffect(() => {
    const host = hostRef.current
    if (!host || typeof IntersectionObserver === "undefined") {
      setNear(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        // One-way: a page that has been drawn stays drawn. Discarding it would mean scrolling back
        // through a document you have already seen and watching it redraw.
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

        // Drawn above the display's own density and scaled back down by CSS, because a sheet in
        // this dialog is nearly always shown smaller than the page really is.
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
        // A superseded render throws RenderingCancelledException; only surface anything else.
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
        // Not shadow-pop: that shadow is tuned to lift a panel off the app's canvas. A sheet of
        // paper wants a plain, slightly heavier drop.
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
