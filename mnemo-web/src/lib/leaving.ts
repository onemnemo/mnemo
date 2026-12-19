// React removes a field without a blur event. Typed text is saved here before the page changes.
const savers = new Set<() => void>()

/** Runs `save` before another page is shown. For an editor that saves in another way than on blur. */
export function saveOnLeave(save: () => void): () => void {
  savers.add(save)
  return () => savers.delete(save)
}

export function saveBeforeLeaving(): void {
  for (const save of [...savers]) {
    try {
      save()
    } catch (error) {
      console.error("[leaving] an open editor could not be saved", error)
    }
  }
  // A focused button keeps its focus because the title bar stays on screen.
  const focused = document.activeElement
  if (focused instanceof HTMLElement && (focused.matches("input, textarea") || focused.isContentEditable)) focused.blur()
}
