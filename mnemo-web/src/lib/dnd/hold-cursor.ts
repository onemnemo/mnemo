import { resolveRenderEngine } from "@/lib/engine"

export type HeldCursor = "grabbing" | "col-resize" | "default"

export const HOLD_CURSOR_CLASS = "app-hold-cursor"
const CURSOR_PROPERTY = "--held-cursor"

let holders = 0

function holdWithClass(cursor: HeldCursor): () => void {
  const root = document.documentElement
  holders += 1
  root.style.setProperty(CURSOR_PROPERTY, cursor)
  root.classList.add(HOLD_CURSOR_CLASS)
  return () => {
    holders -= 1
    if (holders > 0) return
    root.classList.remove(HOLD_CURSOR_CLASS)
    root.style.removeProperty(CURSOR_PROPERTY)
  }
}

// Chromium shows the cursor of the element that captured the pointer. A class on the root would restyle every element of the page.
function holdWithCapture(cursor: HeldCursor, pointerId: number): (() => void) | null {
  if (resolveRenderEngine() !== "chromium") return null
  const holder = document.createElement("div")
  holder.setAttribute("aria-hidden", "true")
  holder.style.cssText = `position:fixed;top:0;left:0;width:1px;height:1px;pointer-events:none;cursor:${cursor}`
  document.body.append(holder)
  try {
    holder.setPointerCapture(pointerId)
  } catch {
    // The pointer is already up, or the press was synthetic.
    holder.remove()
    return null
  }
  return () => holder.remove()
}

/** Shows one cursor everywhere until the returned function runs. The pointer's events go to a holder on the body and still reach window. */
export function holdCursor(cursor: HeldCursor, pointerId: number): () => void {
  const release = holdWithCapture(cursor, pointerId) ?? holdWithClass(cursor)
  let released = false
  return () => {
    if (released) return
    released = true
    release()
  }
}
