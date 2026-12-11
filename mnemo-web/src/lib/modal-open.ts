import { useEffect } from "react"

let count = 0

/** True while a dialog covers the page, so work on the page behind it can wait. */
export function isModalOpen(): boolean {
  return count > 0
}

export function useModalOpen(open: boolean): void {
  useEffect(() => {
    if (!open) return
    count += 1
    return () => {
      count -= 1
    }
  }, [open])
}
