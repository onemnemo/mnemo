import { useEffect, useRef, useState } from "react"

import type { ArrangeCount } from "../api"

export const ARRANGE_COUNT_DELAY = 150

export function useArrangeCount(
  asking: boolean,
  revision: number,
  sizesKey: unknown,
  ask: (signal: AbortSignal) => Promise<ArrangeCount | null>,
): number | null {
  const [answer, setAnswer] = useState<{ reply: ArrangeCount; sizesKey: unknown } | null>(null)
  const latest = useRef(ask)
  useEffect(() => {
    latest.current = ask
  })

  useEffect(() => {
    if (!asking) return
    const aborter = new AbortController()
    const timer = setTimeout(() => {
      latest.current(aborter.signal).then(
        (reply) => {
          if (!aborter.signal.aborted && reply) setAnswer({ reply, sizesKey })
        },
        () => {},
      )
    }, ARRANGE_COUNT_DELAY)
    return () => {
      clearTimeout(timer)
      aborter.abort()
    }
  }, [asking, revision, sizesKey])

  return answer && answer.reply.revision === revision && answer.sizesKey === sizesKey ? answer.reply.moves : null
}
