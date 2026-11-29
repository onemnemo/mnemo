import type { KeyboardEvent } from "react"

export const MARK = "grid size-4 shrink-0 place-items-center text-ink-3"

export function keyOpens(open: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return
    event.preventDefault()
    open()
  }
}

export function keyOpensItem(open: (alt: boolean) => void) {
  return (event: KeyboardEvent) => {
    if (event.key !== "Enter") return
    event.preventDefault()
    open(event.altKey)
  }
}
