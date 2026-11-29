// Link drops are blocked even in text fields. Plain text stays insertable.
function leavesTheApp(transfer: DataTransfer | null): boolean {
  const types = transfer?.types
  // An empty transfer cannot prove a plain-text drop is safe.
  if (!types || types.length === 0) return true
  return types.includes("Files") || types.includes("text/uri-list")
}

export function installNativeDropGuard(): () => void {
  // Cancel dragover to receive drop. Cancel drop to prevent navigation.
  const claim = (event: DragEvent) => {
    if (!leavesTheApp(event.dataTransfer)) return
    event.preventDefault()
  }

  // Bubble after surface-specific drop handlers have run.
  window.addEventListener("dragover", claim)
  window.addEventListener("drop", claim)
  return () => {
    window.removeEventListener("dragover", claim)
    window.removeEventListener("drop", claim)
  }
}
