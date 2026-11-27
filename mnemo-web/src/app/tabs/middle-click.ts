import type { MouseEvent } from "react"

import { tabs } from "./store"

/** Props that make a middle click open the page in a new tab behind this one. */
export function middleClickOpens(route: string) {
  return {
    onMouseDown: (event: MouseEvent) => {
      if (event.button === 1) event.preventDefault()
    },
    onAuxClick: (event: MouseEvent) => {
      if (event.button !== 1) return
      event.preventDefault()
      tabs.openInBackground(route)
    },
  }
}
