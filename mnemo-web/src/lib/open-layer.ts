/** Whether a dialog, menu or list in the document is open. Some stay mounted while closed, hidden or inert. */
export function isLayerOpen(layer: HTMLElement): boolean {
  // Opacity is not read because an opening layer starts at zero.
  if (layer.closest("[data-hidden], [hidden], [inert]")) return false
  return typeof layer.checkVisibility !== "function" || layer.checkVisibility()
}
