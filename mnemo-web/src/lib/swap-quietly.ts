const ATTRIBUTE = "data-swapping"
const FALLBACK_MS = 250

let release: (() => void) | null = null

/**
 * Runs a change that restyles the whole document (a theme or accent swap) with CSS
 * transitions off, so colour jumps once instead of easing on every element. The
 * attribute comes off after the frame that painted the change, with a timer for a
 * hidden window that never runs animation frames.
 */
export function swapQuietly(change: () => void): void {
  const root = document.documentElement
  release?.()
  root.setAttribute(ATTRIBUTE, "")
  change()

  let done = false
  let timer = 0
  let first = 0
  let second = 0
  const finish = () => {
    if (done) return
    done = true
    cancelAnimationFrame(first)
    cancelAnimationFrame(second)
    clearTimeout(timer)
    root.removeAttribute(ATTRIBUTE)
    if (release === finish) release = null
  }
  release = finish
  first = requestAnimationFrame(() => {
    second = requestAnimationFrame(finish)
  })
  timer = window.setTimeout(finish, FALLBACK_MS)
}
