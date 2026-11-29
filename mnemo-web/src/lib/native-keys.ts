// PhotinoX has no native accelerator switch so this guard blocks browser reload, print, find and downloads. The presses it blocks are decided in keybinds/reserved.ts./n
import { isReservedEvent } from "@/keybinds/reserved"

function isApplePlatform(): boolean {
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent)
}

function isEngineAccelerator(event: KeyboardEvent): boolean {
  return isReservedEvent(event, isApplePlatform())
}

/** WebView2 find bar (Ctrl+F, Ctrl+G, F3) and downloads panel (Ctrl+J). These stay bindable. */
function isUnclaimedEngineShortcut(event: KeyboardEvent): boolean {
  if (event.altKey || event.metaKey) return false
  if (event.key === "F3") return !event.ctrlKey
  if (!event.ctrlKey) return false
  const letter = event.code.startsWith("Key") ? event.code.slice(3) : event.key.toUpperCase()
  if (letter === "G") return true
  return !event.shiftKey && (letter === "F" || letter === "J")
}

const refused = new WeakSet<KeyboardEvent>()

// A handler on the same chord needs this because a refused press also arrives prevented.
export function isNativeKeyRefusal(event: KeyboardEvent): boolean {
  return refused.has(event)
}

// An app binding on the same chord must check isNativeKeyRefusal first.
export function installNativeKeyGuard(): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (!isEngineAccelerator(event)) return
    refused.add(event)
    event.preventDefault()
  }

  // Runs after every app handler so a binding on the same chord still runs.
  const onUnclaimed = (event: KeyboardEvent) => {
    if (!event.defaultPrevented && isUnclaimedEngineShortcut(event)) event.preventDefault()
  }

  // Capture runs before any descendant can stop propagation.
  window.addEventListener("keydown", onKeyDown, true)
  window.addEventListener("keydown", onUnclaimed)
  return () => {
    window.removeEventListener("keydown", onKeyDown, true)
    window.removeEventListener("keydown", onUnclaimed)
  }
}
