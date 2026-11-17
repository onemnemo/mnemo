/** How a picked row opens: in place, in a new tab, or in the side peek. */
export type OpenHow = "open" | "tab" | "peek"

/** What a press on a row means: Ctrl or Cmd opens a new tab, Shift the side peek. */
export function howOf(event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): OpenHow {
  if (event.ctrlKey || event.metaKey) return "tab"
  return event.shiftKey ? "peek" : "open"
}
