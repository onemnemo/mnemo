import { navigate } from "@/app/router"
import { openExternally } from "@/lib/external"
import { isSafeUrl } from "@/notes/editor/schema/safe-url"

import type { ElementContent, FlashcardContent, LinkContent, NoteContent } from "../model/document"

export function isFollowable(content: ElementContent): boolean {
  switch (content.$type) {
    case "note":
    case "flashcard":
      return true
    case "link":
      return absoluteUrl((content as LinkContent).url) !== null
    default:
      return false
  }
}

export function followRef(content: ElementContent): void {
  switch (content.$type) {
    case "note":
      navigate("notes", (content as NoteContent).noteId)
      return
    case "flashcard":
      navigate("flashcard-deck", (content as FlashcardContent).deckId)
      return
    case "link": {
      const url = absoluteUrl((content as LinkContent).url)
      if (url) {
        openExternally(url)
      }
      return
    }
    default:
  }
}

export function absoluteUrl(raw: string | undefined): string | null {
  const url = raw?.trim()
  if (!url || !isSafeUrl(url)) {
    return null
  }
  return /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`
}
