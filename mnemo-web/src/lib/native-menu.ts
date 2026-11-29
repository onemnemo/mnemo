// WebView2 would otherwise show its own browser menu on right click.
export function installContextMenuGuard(): () => void {
  const onContextMenu = (event: MouseEvent) => {
    // Shift keeps the native menu in development builds so Inspect stays reachable.
    if (event.shiftKey && import.meta.env.DEV) return
    event.preventDefault()
  }

  // Bubble phase so app menus see the event first because Radix reads defaultPrevented.
  window.addEventListener("contextmenu", onContextMenu)
  return () => window.removeEventListener("contextmenu", onContextMenu)
}
