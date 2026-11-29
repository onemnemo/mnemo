export type OpenHow = "open" | "tab" | "peek"

export function howOf(event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): OpenHow {
  if (event.ctrlKey || event.metaKey) return "tab"
  return event.shiftKey ? "peek" : "open"
}
