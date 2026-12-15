/** On touch a drag starts only after a still hold. Swiping still scrolls. */

export const TOUCH_HOLD_MS = 300

/**
 * Stops page scrolling during a touch drag. A scroll the browser has already started cannot be cancelled.
 * The drag needs a hold first for that reason. Returns a cleanup function.
 */
export function holdTouchScroll(): () => void {
  const stop = (event: TouchEvent) => {
    if (event.cancelable) event.preventDefault()
  }
  window.addEventListener("touchmove", stop, { passive: false })
  return () => window.removeEventListener("touchmove", stop)
}
