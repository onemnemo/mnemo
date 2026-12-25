/**
 * Decides which database view gets keys while focus is on the page body. That happens when a menu, dialog
 * or hidden column removes the focused element. A view keeps the keys until another control is clicked or focused.
 */

import { useCallback, useEffect, useRef } from "react"

type Holder = object

let holder: Holder | null = null
let pressedOutside = false

/**
 * Menus, popovers, toasts and confirm dialogs render outside the view. Clicks in them do not count as leaving.
 * Other dialogs such as settings and the command palette do.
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
 * The browser has one undo stack for the whole page. A field with nothing left to undo would undo typing in the
 * note. While a view has the keys, only the focused element's own history runs.
 */
function onBrowserHistory(event: Event): void {
  const { inputType } = event as InputEvent
  if (!holder || pressedOutside || (inputType !== "historyUndo" && inputType !== "historyRedo") || event.target === document.activeElement) return
  event.preventDefault()
  event.stopPropagation()
}

let watching = 0

/**
 * Blurs the note around a pressed view. Pressing a drag handle does not move focus. Undo after the drag
 * would go to the note.
 */
export function blurAround(view: Element): void {
  const focused = document.activeElement
  if (focused instanceof HTMLElement && focused !== document.body && focused !== view && focused.contains(view)) focused.blur()
}

/**
 * Put `claim` on the view's capture handlers. They run after the document listeners and take the claim back.
 * `onKey` gets keys pressed while focus is on the body. `held` is false after any click outside the view.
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
