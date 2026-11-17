import { useEffect, useState } from "react"

import { searchHost } from "./host"
import { hostAnswerOf, MIN_HOST_QUERY, type HostAnswer } from "./model"

/** How long typing has to pause before the Host is asked. */
export const HOST_DEBOUNCE_MS = 150

export interface HostSearch {
  /** The latest answer, which stays up while the next one is pending so rows do not flicker. */
  answer: HostAnswer | null
  pending: boolean
}

/** Asks the Host for page text, cards and maps once typing pauses, and aborts the request a keystroke replaces. */
export function useHostSearch(query: string): HostSearch {
  const trimmed = query.trim()
  const asked = trimmed.length >= MIN_HOST_QUERY
  const [settled, setSettled] = useState<{ query: string; answer: HostAnswer | null } | null>(null)

  useEffect(() => {
    if (!asked) {
      setSettled(null)
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      searchHost(trimmed, controller.signal).then(
        (response) => {
          if (!controller.signal.aborted) setSettled({ query: trimmed, answer: hostAnswerOf(trimmed, response) })
        },
        () => {
          if (!controller.signal.aborted) setSettled({ query: trimmed, answer: null })
        },
      )
    }, HOST_DEBOUNCE_MS)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [asked, trimmed])

  const current = asked && settled?.query === trimmed
  return { answer: asked ? (settled?.answer ?? null) : null, pending: asked && !current }
}
