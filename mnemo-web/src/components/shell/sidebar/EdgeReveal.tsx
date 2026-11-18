import { Z_LAYERS } from "@/lib/z-layers"
import { useCallback, useEffect, useRef, useState, type FocusEvent, type PointerEvent } from "react"

export const EDGE_OPEN_DELAY = 120
export const EDGE_CLOSE_DELAY = 250

const OPEN_SURFACES = [
  '[role="menu"][data-state="open"]',
  '[role="listbox"][data-state="open"]',
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  "[data-open-order]",
].join(", ")

const POPPER = "[data-radix-popper-content-wrapper]"

function isReallyOpen(el: Element): boolean {
  if (el.closest('[inert], [aria-hidden="true"]')) return false
  const style = window.getComputedStyle(el)
  return style.display !== "none" && style.visibility !== "hidden"
}

function openSurfaces(): Element[] {
  return [...document.querySelectorAll(OPEN_SURFACES)].filter(isReallyOpen)
}

function surfaceOpen(): boolean {
  return openSurfaces().length > 0
}

function isModal(el: Element): boolean {
  const role = el.getAttribute("role")
  return el.hasAttribute("data-open-order") || ((role === "dialog" || role === "alertdialog") && !el.closest(POPPER))
}

// Menus and popovers hold the sheet; a full dialog takes over, so the sheet gets out of its way.
function modalOpen(): boolean {
  return openSurfaces().some(isModal)
}

function popupOpen(): boolean {
  return openSurfaces().some((el) => !isModal(el))
}

let lastKey = ""
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (event) => (lastKey = event.key), true)
  window.addEventListener("pointerdown", () => (lastKey = ""), true)
}

// Focus holds only when the user moved it there; focus a closing menu hands back does not.
function keyboardFocus(target: EventTarget): boolean {
  if (lastKey !== "Tab" && !lastKey.startsWith("Arrow")) return false
  try {
    return target instanceof Element && target.matches(":focus-visible")
  } catch {
    return false
  }
}

export interface EdgeRevealSheetProps {
  /** Present while the sheet is out, so an editor knows Escape is the sheet's to take. */
  "data-edge-shown"?: ""
  onPointerEnter: () => void
  onPointerLeave: () => void
  onPointerDownCapture: () => void
  onDragStart: () => void
  onFocusCapture: (event: FocusEvent<HTMLElement>) => void
  onBlurCapture: (event: FocusEvent<HTMLElement>) => void
}

/**
 * The hidden sidebar's edge reveal: resting on the left strip slides the sidebar in as a sheet,
 * and leaving it slides it away. Opening waits a beat and closing waits a little longer, and
 * neither happens while something inside the sheet is in use.
 */
export function useEdgeReveal({ enabled, collapsed }: { enabled: boolean; collapsed: boolean }) {
  const active = enabled && collapsed
  const [shown, setShown] = useState(false)
  const sheet = useRef<HTMLElement | null>(null)
  const openTimer = useRef<number | undefined>(undefined)
  const closeTimer = useRef<number | undefined>(undefined)
  const inside = useRef(false)
  const focused = useRef(false)
  const pressing = useRef(false)
  const shownRef = useRef(false)

  const set = useCallback((next: boolean) => {
    shownRef.current = next
    setShown(next)
  }, [])

  const clear = () => {
    window.clearTimeout(openTimer.current)
    window.clearTimeout(closeTimer.current)
  }

  const held = useCallback(() => {
    if (modalOpen()) return false
    if (inside.current || focused.current || pressing.current) return true
    if (sheet.current?.querySelector('[aria-haspopup][aria-expanded="true"]')) return true
    return popupOpen()
  }, [])

  const scheduleClose = useCallback(() => {
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(function attempt() {
      if (held()) closeTimer.current = window.setTimeout(attempt, EDGE_CLOSE_DELAY)
      else set(false)
    }, EDGE_CLOSE_DELAY)
  }, [held, set])

  const close = useCallback(() => {
    clear()
    inside.current = false
    focused.current = false
    pressing.current = false
    set(false)
  }, [set])

  useEffect(() => {
    inside.current = false
    focused.current = false
    pressing.current = false
    if (!active) close()
    return clear
  }, [active, close])

  useEffect(() => {
    if (!shown) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      if (surfaceOpen()) return
      const target = sheet.current?.contains(document.activeElement) ? document.activeElement : null
      if (target instanceof HTMLElement) target.blur()
      close()
    }
    document.addEventListener("keydown", onKey)
    const watcher = new MutationObserver(() => {
      if (modalOpen()) close()
    })
    watcher.observe(document.body, { childList: true, subtree: true, attributeFilter: ["data-state", "data-open-order"] })
    return () => {
      document.removeEventListener("keydown", onKey)
      watcher.disconnect()
    }
  }, [shown, close])

  useEffect(() => {
    const release = () => {
      pressing.current = false
    }
    const types = ["pointerup", "pointercancel", "dragend", "drop"]
    for (const type of types) window.addEventListener(type, release, true)
    return () => {
      for (const type of types) window.removeEventListener(type, release, true)
    }
  }, [])

  const stripProps = {
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.buttons > 0) return
      window.clearTimeout(closeTimer.current)
      if (shownRef.current) return
      window.clearTimeout(openTimer.current)
      openTimer.current = window.setTimeout(() => set(true), EDGE_OPEN_DELAY)
    },
    onPointerLeave: () => {
      window.clearTimeout(openTimer.current)
      if (shownRef.current && !inside.current) scheduleClose()
    },
    onPointerDown: () => {
      window.clearTimeout(openTimer.current)
    },
  }

  const sheetProps: EdgeRevealSheetProps = {
    "data-edge-shown": active && shown ? "" : undefined,
    onPointerEnter: () => {
      inside.current = true
      window.clearTimeout(closeTimer.current)
    },
    onPointerLeave: () => {
      inside.current = false
      if (shownRef.current) scheduleClose()
    },
    onPointerDownCapture: () => {
      pressing.current = true
    },
    onDragStart: () => {
      pressing.current = true
    },
    onFocusCapture: (event) => {
      if (!keyboardFocus(event.target)) return
      focused.current = true
      window.clearTimeout(closeTimer.current)
    },
    onBlurCapture: (event) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
      focused.current = false
      if (shownRef.current && !inside.current) scheduleClose()
    },
  }

  return { active, shown: active && shown, stripProps, sheetProps, sheetRef: sheet }
}

/** The 14px strip down the left edge, below the titlebar so drag and the window buttons stay clear. */
export function EdgeStrip({ stripProps }: { stripProps: ReturnType<typeof useEdgeReveal>["stripProps"] }) {
  return (
    <div
      aria-hidden
      data-testid="edge-strip"
      className="absolute bottom-0 left-0 w-3.5"
      style={{ top: "var(--topbar-h)", zIndex: Z_LAYERS.sidebarStrip }}
      {...stripProps}
    />
  )
}
