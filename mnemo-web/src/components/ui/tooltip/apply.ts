// Not title since the tooltip host removes it and an attribute change on a ProseMirror node is a document change.
export function applyTooltip(element: HTMLElement, label: string, chord?: string | null): void {
  element.dataset.tooltip = label
  if (chord) element.dataset.tooltipChord = chord
  element.removeAttribute("title")
}
