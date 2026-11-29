import { useRef } from "react"

import { useOpenAfterMenu } from "@/components/ui/menu-focus"

/** Wires a card row's context menu to `CardMovePicker`: spread `trigger` on the row. */
export function useRowMoveTo(open: (at: { x: number; y: number }) => void) {
  const point = useRef({ x: 0, y: 0 })
  const after = useOpenAfterMenu(() => open(point.current))
  return {
    trigger: {
      onContextMenu: (event: { clientX: number; clientY: number }) => {
        point.current = { x: event.clientX, y: event.clientY }
      },
    },
    choose: after.choose,
    opensDialog: after.opensDialog,
  }
}
