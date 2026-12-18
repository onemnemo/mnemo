import type { KeyboardEvent as ReactKeyboardEvent } from "react"

/**
 * Whether an input method is using this key. WebKit sends the Return that confirms a conversion after the
 * composition has ended, and only its key code of 229 tells it from a real Return.
 */
export function isComposingKey(event: KeyboardEvent | ReactKeyboardEvent): boolean {
  const native = "nativeEvent" in event ? event.nativeEvent : event
  return native.isComposing || native.keyCode === 229
}

/** For the Escape handler of a menu or a popover: an Escape that drops a conversion in one of its fields leaves it open. */
export function escapeHandler(onEscape?: (event: KeyboardEvent) => void) {
  return (event: KeyboardEvent) => {
    if (isComposingKey(event)) event.preventDefault()
    else onEscape?.(event)
  }
}
