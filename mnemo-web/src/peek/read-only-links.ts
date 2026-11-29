import { openExternally } from "@/lib/external"

import { followNoteInPeek } from "./store"

// A read only note is not protected by contenteditable so the click is intercepted here.
export type PeekLinkAction =
  | { readonly kind: "note"; readonly id: string }
  | { readonly kind: "external"; readonly url: string }
  | { readonly kind: "none" }

const NOTE_ROUTE = /^#\/?notes\/([^/?#]+)/
const EXTERNAL_SCHEME = /^https?:/i

export function noteIdOfHref(href: string): string | null {
  const match = NOTE_ROUTE.exec(href.trim())
  return match ? decodeURIComponent(match[1]) : null
}

export function peekLinkAction(href: string): PeekLinkAction {
  const value = href.trim()
  if (value === "") return { kind: "none" }

  const note = NOTE_ROUTE.exec(value)
  if (note) return { kind: "note", id: decodeURIComponent(note[1]) }
  if (value.startsWith("#")) return { kind: "none" }
  if (EXTERNAL_SCHEME.test(value)) return { kind: "external", url: value }

  // The host opens only http and https so mailto and tel have nowhere to go.
  return { kind: "none" }
}

export function runPeekLinkAction(action: PeekLinkAction): void {
  if (action.kind === "note") followNoteInPeek(action.id)
  else if (action.kind === "external") openExternally(action.url)
}

// Capture phase so it runs before the page reference view handlers.
export function installPeekLinkGuard(root: HTMLElement): () => void {
  const activate = (event: Event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const anchor = target.closest("a[href]")
    if (!anchor || !root.contains(anchor)) return

    event.preventDefault()
    event.stopPropagation()
    runPeekLinkAction(peekLinkAction(anchor.getAttribute("href") ?? ""))
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return
    activate(event)
  }

  root.addEventListener("click", activate, true)
  root.addEventListener("keydown", onKeyDown, true)
  return () => {
    root.removeEventListener("click", activate, true)
    root.removeEventListener("keydown", onKeyDown, true)
  }
}
