/** The rule every drag in a database view follows on touch: a press held still first, so a swipe scrolls. */

/** How long a touch press holds still before it may become a drag. */
export const TOUCH_HOLD_MS = 300

/**
 * Keeps the page from scrolling under a touch drag that has started. A touch the browser already took as
 * a scroll cannot be taken back, which is why the press holds still first. Returns the call that ends it.
 */
export function holdTouchScroll(): () => void {
  const stop = (event: TouchEvent) => {
    if (event.cancelable) event.preventDefault()
  }
  window.addEventListener("touchmove", stop, { passive: false })
  return () => window.removeEventListener("touchmove", stop)
}
