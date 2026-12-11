import { resolveRenderEngine } from "@/lib/engine"

// WebKitGTK ignores the unprefixed userSelect property so the drag guards toggle one body class.
// On Chromium the class would restyle every element of the page, which a long note feels at the start and end of each drag.

export const DRAGGING_CLASS = "app-dragging"

let guarding = false

// The browser grows a text selection as the default action of these events.
function preventSelection(event: Event): void {
  event.preventDefault()
}

export function suppressTextSelection(): void {
  if (resolveRenderEngine() !== "chromium") {
    document.body.classList.add(DRAGGING_CLASS)
    return
  }
  if (guarding) return
  guarding = true
  window.addEventListener("mousemove", preventSelection, true)
  window.addEventListener("selectstart", preventSelection, true)
}

export function restoreTextSelection(): void {
  document.body.classList.remove(DRAGGING_CLASS)
  if (!guarding) return
  guarding = false
  window.removeEventListener("mousemove", preventSelection, true)
  window.removeEventListener("selectstart", preventSelection, true)
}
