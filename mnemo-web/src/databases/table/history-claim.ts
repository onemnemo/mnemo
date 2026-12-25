/**
 * Which database view keys belong to once focus has fallen to the page body, as it does when a menu,
 * a dialog or a hidden column takes the focused element away. A view holds the claim from the last
 * press or focus inside it (its portals too) until one lands somewhere else.
 */

import { useCallback, useEffect, useRef } from "react"

type Holder = object

let holder: Holder | null = null
let pressedOutside = false

/**
 * Menus, popovers, toasts and a confirm dialog are drawn outside the view's DOM and say nothing about
 * where the person went. Other dialogs, as settings and the command palette, are somewhere else.
 */
const OVERLAY = '[data-radix-popper-content-wrapper], [role="menu"], [data-app-dialog], [data-toast-region]'

const TAKES_KEYS = 'a, button, input, select, textarea, [tabindex], [role="dialog"], [contenteditable="true"]'

function onOutside(event: Event): void {
  const target = event.target
  if (!holder || (target instanceof Element && target.closest(OVERLAY))) return
  // Clicking empty space moves focus to the body. Undo should still work there.
  if (event.type === "pointerdown" && target instanceof Element && !target.closest(TAKES_KEYS)) {
    pressedOutside = true
    return
  }
  holder = null
}

/**
 * The browser keeps one undo stack for the whole page, so a field here with nothing left to undo would
 * undo typing in the note. Only the focused element's own history runs while a view holds the keys.
 */
function onBrowserHistory(event: Event): void {
  const { inputType } = event as InputEvent
  if (!holder || pressedOutside || (inputType !== "historyUndo" && inputType !== "historyRedo") || event.target === document.activeElement) return
  event.preventDefault()
  event.stopPropagation()
}

let watching = 0

/**
 * Takes focus from the note around a view that is pressed. A press on a drag handle moves no focus, so
 * the history keys after the drag would go to the note.
 */
export function blurAround(view: Element): void {
  const focused = document.activeElement
  if (focused instanceof HTMLElement && focused !== document.body && focused !== view && focused.contains(view)) focused.blur()
}

/**
 * `claim` goes on the view's capture handlers: they run after the document's, so a press inside takes
 * the claim back at once. `onKey` gets the keys pressed while focus is on the body. `held` is false after
 * any click outside the view.
 */
export function useHistoryClaim(onKey: (event: KeyboardEvent) => void): { claim: () => void; held: () => boolean } {
  const self = useRef<Holder>({})
  const keyRef = useRef(onKey)
  keyRef.current = onKey

  useEffect(() => {
    const mine = self.current
    const onKeyDown = (event: KeyboardEvent) => {
      if (holder !== mine || (event.target !== document.body && event.target !== document.documentElement)) return
      keyRef.current(event)
    }
    if (watching++ === 0) {
      document.addEventListener("pointerdown", onOutside, true)
      document.addEventListener("focusin", onOutside, true)
      document.addEventListener("beforeinput", onBrowserHistory, true)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      if (--watching === 0) {
        document.removeEventListener("pointerdown", onOutside, true)
        document.removeEventListener("focusin", onOutside, true)
        document.removeEventListener("beforeinput", onBrowserHistory, true)
      }
      if (holder === mine) holder = null
    }
  }, [])

  const claim = useCallback(() => {
    holder = self.current
    pressedOutside = false
  }, [])
  const held = useCallback(() => holder === self.current && !pressedOutside, [])
  return { claim, held }
}
