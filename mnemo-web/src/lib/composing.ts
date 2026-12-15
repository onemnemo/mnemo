import type { KeyboardEvent as ReactKeyboardEvent } from "react"

/**
 * Whether an input method is using this key. WebKit sends the Return that confirms a conversion after the
 * composition has ended. Only its key code of 229 tells it from a real Return.
 */
export function isComposingKey(event: KeyboardEvent | ReactKeyboardEvent): boolean {
  const native = "nativeEvent" in event ? event.nativeEvent : event
  return native.isComposing || native.keyCode === 229
}

/** For the Escape handler of a menu or popover. An Escape that cancels a conversion in one of its fields must not close it. */
export function escapeHandler(onEscape?: (event: KeyboardEvent) => void) {
  return (event: KeyboardEvent) => {
    if (isComposingKey(event)) event.preventDefault()
    else onEscape?.(event)
  }
}
