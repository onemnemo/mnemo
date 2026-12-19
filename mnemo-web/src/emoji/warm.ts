// The first layout of a colour emoji costs about a millisecond, so a grid that shows a few hundred
// new ones at once stalls for half a second. The glyph cache outlives the element that filled it,
// so laying the emoji out off screen in idle time makes the picker cheap to scroll.

/** Same size as the picker cells, since the cache is per font size. */
export const EMOJI_GLYPH_PX = 17

const BATCH = 4
/** Where requestIdleCallback is missing, as in WebKit: a short slice, then a frame's rest. */
const FALLBACK_BUDGET_MS = 4
const FALLBACK_GAP_MS = 16

const warmed = new Set<string>()
let queue: string[] = []
let host: HTMLElement | null = null
let scheduled = false

/** The latest call goes first, since it is the order the picker is about to show. */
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

/** For tests: what is still waiting, and a clean slate. */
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
