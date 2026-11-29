import { useCallback, useRef } from "react"

import { dialog, type ConfirmOptions } from "@/stores/dialog"

interface DiscardGuardOptions {
  isDirty: () => boolean
  onClose: () => void
  confirmation: ConfirmOptions
}

/** A second gesture while the question is open is ignored. */
export function useDiscardGuard(options: DiscardGuardOptions): () => Promise<void> {
  const latest = useRef(options)
  latest.current = options
  const pending = useRef(false)

  return useCallback(async () => {
    if (pending.current) return
    pending.current = true
    try {
      const current = latest.current
      if (current.isDirty() && !(await dialog.confirm(current.confirmation))) return
      latest.current.onClose()
    } finally {
      pending.current = false
    }
  }, [])
}
