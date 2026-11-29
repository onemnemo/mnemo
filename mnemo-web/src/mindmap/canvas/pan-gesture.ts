import { isMac } from "@/keybinds/chord"

// The runtime and the selection controller share this so they cannot disagree.
// On macOS Ctrl is the secondary click so panning uses Cmd there.
export function panModifier(event: { readonly ctrlKey: boolean; readonly metaKey: boolean }): boolean {
  return isMac ? event.metaKey : event.ctrlKey
}

export function onNode(target: EventTarget | null): boolean {
  return (target as HTMLElement | null)?.closest?.(".mm-node") != null
}
