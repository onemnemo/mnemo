// The first layout of a colour emoji takes about a millisecond. A few hundred new ones at once block the page.
// The glyph cache outlives the element that filled it. Laying the emoji out off screen in idle time makes the
// picker fast to scroll.

/** Same size as the picker cells because the cache is per font size. */
export const EMOJI_GLYPH_PX = 17

const BATCH = 4
/** For engines without requestIdleCallback, such as WebKit. It runs a short slice and then waits a frame. */
const FALLBACK_BUDGET_MS = 4
const FALLBACK_GAP_MS = 16

const warmed = new Set<string>()
let queue: string[] = []
let host: HTMLElement | null = null
let scheduled = false

/** The latest call goes first because the picker is about to show those. */
export function warmEmojiGlyphs(chars: readonly string[]): void {
  const first = chars.filter((char) => !warmed.has(char))
  const moved = new Set(first)
  queue = [...first, ...queue.filter((char) => !moved.has(char))]
  schedule()
}

function schedule(): void {
  if (scheduled || queue.length === 0) return
  scheduled = true

  if (typeof requestIdleCallback === "function") {
    requestIdleCallback((deadline) => step(() => deadline.timeRemaining()))
  } else {
    setTimeout(() => {
      const end = performance.now() + FALLBACK_BUDGET_MS
      step(() => end - performance.now())
    }, FALLBACK_GAP_MS)
  }
}

function step(remaining: () => number): void {
  scheduled = false
  const target = (host ??= createHost())

  while (queue.length > 0 && remaining() > 2) {
    const batch = queue.splice(0, BATCH)
    target.textContent = batch.join(" ")
    // Reading a size forces the layout that fills the glyph cache.
    void target.offsetWidth
    for (const char of batch) warmed.add(char)
  }

  target.textContent = ""
  schedule()
}

function createHost(): HTMLElement {
  const element = document.createElement("div")
  element.setAttribute("aria-hidden", "true")
  element.style.cssText = `position:fixed;left:-10000px;top:0;width:1px;height:1px;overflow:hidden;visibility:hidden;pointer-events:none;contain:strict;font-size:${EMOJI_GLYPH_PX}px;line-height:1`
  document.body.appendChild(element)
  return element
}

/** Used by tests to read what is still waiting and to reset it. */
export const warmState = {
  pending: (): readonly string[] => queue,
  hostText: (): string | null => host?.textContent ?? null,
  reset: (): void => {
    warmed.clear()
    queue = []
    host?.remove()
    host = null
    scheduled = false
  },
}
