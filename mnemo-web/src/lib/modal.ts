import { useEffect } from "react"

// Window shortcuts check this before acting so Space cannot grade a card behind a dialog.
// Radix sets role and data-state on every open dialog. The DOM check covers them all.
export function isModalOpen(): boolean {
  return document.querySelector('[role="dialog"][data-state="open"]') !== null
}

let covers = 0

/**
 * True while a dialog that called usePageCover is open, so work on the page behind it can wait.
 * A counter because it is read often enough that querying the DOM each time costs too much.
 */
export function isPageCovered(): boolean {
  return covers > 0
}

export function usePageCover(open: boolean): void {
  useEffect(() => {
    if (!open) return
    covers += 1
    return () => {
      covers -= 1
    }
  }, [open])
}
