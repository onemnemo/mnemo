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
  const onUnclaimed = (event: KeyboardEvent) => {
    if (!event.defaultPrevented && isUnclaimedEngineShortcut(event)) event.preventDefault()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (isEngineAccelerator(event)) {
      refused.add(event)
      event.preventDefault()
      return
    }
    // Added again during this press so it runs after every app handler on window, including ones installed later.
    if (isUnclaimedEngineShortcut(event)) {
      window.removeEventListener("keydown", onUnclaimed)
      window.addEventListener("keydown", onUnclaimed, { once: true })
    }
  }

  // Capture runs before any descendant can stop the refusal.
  window.addEventListener("keydown", onKeyDown, true)
  return () => {
    window.removeEventListener("keydown", onKeyDown, true)
    window.removeEventListener("keydown", onUnclaimed)
  }
}
