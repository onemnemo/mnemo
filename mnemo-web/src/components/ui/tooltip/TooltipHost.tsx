import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

import { formatChordParts } from "@/keybinds/chord"
import { cn } from "@/lib/utils"

import { placeTooltip, type Placement, type TooltipSide } from "./placement"

const SHOW_DELAY = 400
const WARM_WINDOW = 320
const OFFSET = 8
const EDGE_PADDING = 8

const SIDES: readonly TooltipSide[] = ["top", "bottom", "left", "right"]

interface Shown {
  readonly anchor: HTMLElement
  readonly label: string
  readonly chord: string | null
  readonly detail: string | null
  readonly side: TooltipSide
}

function sideOf(value: string | null): TooltipSide {
  return SIDES.find((side) => side === value) ?? "top"
}

function hintFor(target: EventTarget | null): Shown | null {
  if (!(target instanceof Element)) return null
  const anchor = target.closest<HTMLElement>("[data-tooltip],[title]")
  if (!anchor) return null

  const own = anchor.getAttribute("data-tooltip")
  if (own) {
    return {
      anchor,
      label: own,
      chord: anchor.getAttribute("data-tooltip-chord"),
      detail: anchor.getAttribute("data-tooltip-detail"),
      side: sideOf(anchor.getAttribute("data-tooltip-side")),
    }
  }

  const title = anchor.getAttribute("title")
  if (!title) return null
  // Editor controls use data-tooltip since removing title from a ProseMirror node changes the document.
  if (anchor.isContentEditable) return null
  return { anchor, label: title, chord: null, detail: null, side: "top" }
}

export function TooltipHost() {
  const [shown, setShown] = useState<Shown | null>(null)
  const [placement, setPlacement] = useState<Placement | null>(null)
  const tipRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let timer = 0
    let anchor: HTMLElement | null = null
    let lastHide = 0
    let pressed = false

    // Chromium starts its own OS tooltip from title on entry and the page cannot cancel it so title comes off on arrival.
    let latched: { anchor: HTMLElement; title: string | null; named: boolean } | null = null

    function latch(next: Shown): void {
      const title = next.anchor.getAttribute("title")
      if (title == null) {
        latched = { anchor: next.anchor, title: null, named: false }
        return
      }
      next.anchor.removeAttribute("title")
      // Title names a textless control so the same words go to aria-label while it is removed.
      const named =
        !next.anchor.hasAttribute("aria-label") &&
        !next.anchor.hasAttribute("aria-labelledby") &&
        !next.anchor.textContent?.trim()
      if (named) next.anchor.setAttribute("aria-label", title)
      latched = { anchor: next.anchor, title, named }
    }

    function release(): void {
      if (!latched) return
      const { anchor: held, title, named } = latched
      latched = null
      if (title == null) return
      if (named) held.removeAttribute("aria-label")
      // Restore only when no title is set since a re-render may have written a newer one.
      if (!held.hasAttribute("title")) held.setAttribute("title", title)
    }

    function cancel(): void {
      if (timer) {
        window.clearTimeout(timer)
        timer = 0
      }
    }

    function hide(): void {
      cancel()
      if (!anchor) return
      anchor = null
      lastHide = Date.now()
      setShown(null)
    }

    function show(next: Shown): void {
      timer = 0
      anchor = next.anchor
      setShown(next)
    }

    function request(target: EventTarget | null, immediate: boolean): void {
      // Reading it again would restart the delay as the pointer crosses an icon inside a button.
      if (latched && target instanceof Node && latched.anchor.contains(target)) return
      release()
      const next = hintFor(target)
      if (!next) {
        hide()
        return
      }
      cancel()
      latch(next)
      // The hint would lie over the menu or popover the button has open.
      if (/^(menu|dialog)$/.test(next.anchor.getAttribute("aria-haspopup") ?? "") && next.anchor.getAttribute("aria-expanded") === "true") {
        hide()
        return
      }
      if (immediate || Date.now() - lastHide < WARM_WINDOW) {
        show(next)
        return
      }
      timer = window.setTimeout(() => show(next), SHOW_DELAY)
    }

    function onOver(event: PointerEvent): void {
      // Touch has no hover. A tooltip shown on tap would block the tap.
      if (event.pointerType === "touch" || pressed) return
      request(event.target, false)
    }

    function onMove(): void {
      // A control can unmount under a resting pointer and fire no event so its tooltip would stay up.
      if (latched && !latched.anchor.isConnected) {
        latched = null
        hide()
      }
    }

    function onLeave(): void {
      hide()
      release()
    }

    function onDown(): void {
      pressed = true
      hide()
    }

    function onBlur(): void {
      // A menu moves focus to the row under the pointer. This blur must not hide the hint.
      if (latched && latched.anchor.matches(":hover")) return
      hide()
      if (latched && !latched.anchor.matches(":hover")) release()
    }

    function onUp(): void {
      pressed = false
    }

    function onFocus(event: FocusEvent): void {
      // Keyboard focus only since a click also focuses a button and would flash the toolbar.
      const target = event.target
      if (!(target instanceof Element) || !target.matches(":focus-visible")) return
      request(target, true)
    }

    document.addEventListener("pointerover", onOver)
    document.addEventListener("pointerleave", onLeave)
    document.addEventListener("pointermove", onMove)
    document.addEventListener("pointerdown", onDown, true)
    document.addEventListener("pointerup", onUp, true)
    document.addEventListener("pointercancel", onUp, true)
    document.addEventListener("focusin", onFocus)
    document.addEventListener("focusout", onBlur)
    document.addEventListener("keydown", hide)
    // Capture phase since a scroll inside a container does not reach document.
    document.addEventListener("scroll", hide, true)
    window.addEventListener("blur", hide)

    return () => {
      cancel()
      release()
      document.removeEventListener("pointerover", onOver)
      document.removeEventListener("pointerleave", onLeave)
      document.removeEventListener("pointermove", onMove)
      document.removeEventListener("pointerdown", onDown, true)
      document.removeEventListener("pointerup", onUp, true)
      document.removeEventListener("pointercancel", onUp, true)
      document.removeEventListener("focusin", onFocus)
      document.removeEventListener("focusout", onBlur)
      document.removeEventListener("keydown", hide)
      document.removeEventListener("scroll", hide, true)
      window.removeEventListener("blur", hide)
    }
  }, [])

  // Layout effect so the tooltip never shows at the origin.
  useLayoutEffect(() => {
    const tip = tipRef.current
    if (!shown || !tip) {
      setPlacement(null)
      return
    }
    const anchor = shown.anchor.getBoundingClientRect()
    const box = tip.getBoundingClientRect()
    setPlacement(
      placeTooltip(
        { x: anchor.x, y: anchor.y, width: anchor.width, height: anchor.height },
        { width: box.width, height: box.height },
        { width: window.innerWidth, height: window.innerHeight },
        shown.side,
        { offset: OFFSET, padding: EDGE_PADDING },
      ),
    )
  }, [shown])

  if (!shown) return null

  const keys = shown.chord ? formatChordParts(shown.chord) : []

  return createPortal(
    <div
      // Keyed on the text so the entrance animation replays for each control.
      key={`${shown.label}|${shown.detail ?? ""}`}
      ref={tipRef}
      role="presentation"
      aria-hidden
      className={cn(
        "animate-pop-in pointer-events-none fixed z-[300] flex items-center gap-2 rounded-pop",
        shown.detail ? "py-[5px] leading-[1.3]" : "h-[30px]",
        "bg-tooltip-surface text-[12.5px] font-medium tracking-[-0.004em] text-tooltip-ink shadow-pop",
        keys.length > 0 ? "pl-2.5 pr-2" : "px-2.5",
      )}
      // Positioned with left and top because the entrance animates transform.
      style={{
        left: placement?.x ?? 0,
        top: placement?.y ?? 0,
        visibility: placement ? "visible" : "hidden",
      }}
    >
      {shown.detail ? (
        <span className="flex flex-col whitespace-nowrap">
          <span>{shown.label}</span>
          <span className="max-w-[260px] whitespace-normal font-normal opacity-62 [overflow-wrap:anywhere]">{shown.detail}</span>
        </span>
      ) : (
        <span className="whitespace-nowrap">{shown.label}</span>
      )}
      {keys.map((key, index) => (
        <kbd
          key={`${key}:${index}`}
          className="grid h-[18px] min-w-[18px] place-items-center rounded-sm bg-tooltip-key px-1 font-sans text-[11px] font-semibold text-tooltip-key-ink"
        >
          {key}
        </kbd>
      ))}
    </div>,
    document.body,
  )
}
