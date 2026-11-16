import { createContext, useContext, useEffect } from "react"

/** Told which row is being renamed, so the tree keeps it drawn while it scrolls out of the window. */
export const RenamingContext = createContext<(update: (key: string | null) => string | null) => void>(() => {})

export function usePinWhileEditing(treeKey: string, editing: boolean) {
  const pin = useContext(RenamingContext)
  useEffect(() => {
    if (!editing) return
    pin(() => treeKey)
    return () => pin((key) => (key === treeKey ? null : key))
  }, [pin, treeKey, editing])
}
