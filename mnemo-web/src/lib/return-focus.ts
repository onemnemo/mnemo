import { useMemo, useRef } from "react"

const MENU = '[role="menu"]'
const KEPT = 12

interface Stop {
  element: WeakRef<HTMLElement>
  inMenu: boolean
  /** The user left this place for nothing in particular, with a press on the page. */
  left?: boolean
}

// Newest first. A menu item is gone by the time the dialog it opened reads the focus, so the place before it has to be known.
let trail: Stop[] = []

function remember(event: FocusEvent): void {
  const element = event.target
  if (!(element instanceof HTMLElement)) return
  const menu = element.closest(MENU)
  // A menu opened with the pointer never focuses its button.
  const button = menu && menuButton(menu)
  if (button) note(button, false)
  note(element, menu !== null)
}

function leave(event: FocusEvent): void {
  const element = event.target
  if (event.relatedTarget !== null || !(element instanceof HTMLElement) || element.closest(MENU)) return
  trail = [{ element: new WeakRef(element), inMenu: false, left: true }, ...trail].slice(0, KEPT)
}

function note(element: HTMLElement, inMenu: boolean): void {
  const others = trail.filter((stop) => stop.element.deref() !== element)
  trail = [{ element: new WeakRef(element), inMenu }, ...others].slice(0, KEPT)
}

/** The button of a menu, or of the outermost menu when this one is a submenu. */
function menuButton(menu: Element): HTMLElement | null {
  const button = document.getElementById(menu.getAttribute("aria-labelledby") ?? "")
  const outer = button?.closest(MENU)
  return outer && outer !== menu ? menuButton(outer) : button
}

if (typeof document !== "undefined") {
  document.addEventListener("focusin", remember, true)
  document.addEventListener("focusout", leave, true)
}

/** Focus in a menu is passing: a menu that is fading out can take it back for a moment from what it opened. */
export function isInMenu(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(MENU) !== null
}

/** Call as a layer opens. The function it returns puts focus back where it was, once the layer has closed. */
export function holdFocusReturn(layer: Element | null): () => void {
  const active = document.activeElement
  const opener = active instanceof HTMLElement && active !== document.body && !layer?.contains(active) ? active : null
  const places = opener && !opener.closest(MENU) ? [opener, ...placesBefore(layer)] : placesBefore(layer)

  return () => {
    const now = document.activeElement
    // Something else has taken the focus since, such as a page the dialog made.
    if (now && now !== document.body && !layer?.contains(now)) return
    for (const element of places) {
      if (!element.isConnected) continue
      element.focus({ preventScroll: true })
      if (document.activeElement === element) return
    }
  }
}

function placesBefore(layer: Element | null): HTMLElement[] {
  const places: HTMLElement[] = []
  for (const stop of trail) {
    const element = stop.element.deref()
    if (!element || stop.inMenu || layer?.contains(element)) continue
    if (!stop.left) places.push(element)
    // An element that was removed loses the focus the same way, but the user did not leave it.
    else if (element.isConnected) break
  }
  return places
}

/** The focus handlers of a Radix dialog that has no trigger of its own, which would otherwise leave focus nowhere. */
export function useFocusReturn(): { onOpenAutoFocus: (event: Event) => void; onCloseAutoFocus: (event: Event) => void } {
  const giveBack = useRef<(() => void) | null>(null)
  return useMemo(
    () => ({
      onOpenAutoFocus: (event) => {
        giveBack.current = holdFocusReturn(event.currentTarget as Element)
      },
      onCloseAutoFocus: (event) => {
        event.preventDefault()
        const layer = event.currentTarget as Element
        // StrictMode closes and opens the dialog again in place.
        if (layer.isConnected) return
        // A field with autoFocus takes the focus before the open handler could run.
        const run = giveBack.current ?? holdFocusReturn(layer)
        giveBack.current = null
        run()
      },
    }),
    [],
  )
}
