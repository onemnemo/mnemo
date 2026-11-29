import type { MouseEvent } from "react"

/** Reads the event path because the target can be a detached SVG node. */
export function isCardActionClick(event: MouseEvent): boolean {
  return event.nativeEvent
    .composedPath()
    .some((node) => node instanceof Element && (node.tagName === "BUTTON" || node.hasAttribute("data-card-actions")))
}
