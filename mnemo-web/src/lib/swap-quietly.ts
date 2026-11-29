const ATTRIBUTE = "data-swapping"
const FALLBACK_MS = 250

let release: (() => void) | null = null

// Hidden windows run no animation frames. The timer is the fallback.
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
