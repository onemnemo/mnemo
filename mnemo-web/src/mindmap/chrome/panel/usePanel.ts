import { useState } from "react"

// Reset during render so the first render of a new selection is already shut.
export function usePanel<K extends string>(selectionKey: string) {
  const [open, setOpen] = useState<K | null>(null)
  const [seen, setSeen] = useState(selectionKey)
  if (seen !== selectionKey) {
    setSeen(selectionKey)
    setOpen(null)
  }
  return {
    open: seen === selectionKey ? open : null,
    toggle: (panel: K) => setOpen(open === panel ? null : panel),
    close: () => setOpen(null),
  }
}
