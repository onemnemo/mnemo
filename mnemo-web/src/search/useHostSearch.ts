import { useEffect, useState } from "react"

import { searchHost } from "./host"
import { hostAnswerOf, MIN_HOST_QUERY, type HostAnswer } from "./model"

export const HOST_DEBOUNCE_MS = 150

export interface HostSearch {
  // Stays up while the next answer is pending so rows do not flicker.
  answer: HostAnswer | null
  pending: boolean
}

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
