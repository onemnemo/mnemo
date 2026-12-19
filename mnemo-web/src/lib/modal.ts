import { useEffect } from "react"

// Window shortcuts check this before acting so Space cannot grade a card behind a dialog.
// Radix sets role and data-state on every open dialog. The DOM check covers them all.
export function isModalOpen(): boolean {
  return document.querySelector('[role="dialog"][data-state="open"]') !== null
}

let covers = 0

/**
 * True while a dialog that called usePageCover is open. Work on the page behind it can then wait.
 * Uses a counter because querying the DOM on each of the frequent reads costs too much.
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
