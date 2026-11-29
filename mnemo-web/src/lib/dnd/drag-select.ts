// WebKitGTK ignores the unprefixed userSelect property so the drag guards toggle one body class.

export const DRAGGING_CLASS = "app-dragging"

export function suppressTextSelection(): void {
  document.body.classList.add(DRAGGING_CLASS)
}

export function restoreTextSelection(): void {
  document.body.classList.remove(DRAGGING_CLASS)
}
