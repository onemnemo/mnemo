import { useEffect, type ReactNode } from "react"

import { dispatchAppEvent } from "./dispatch"
import { connectEventStream } from "./sse-client"
import { useEventStreamStore } from "./store"

// The stream is a side channel and never gates the UI.
export function EventStreamProvider({ children }: { children: ReactNode }) {
  const setStatus = useEventStreamStore((s) => s.setStatus)

  useEffect(() => {
    // The live flag keeps a discarded StrictMode connection from reaching the store.
    let live = true

    const dispose = connectEventStream({
      onEvent: (event) => { if (live) dispatchAppEvent(event) },
      onOpen: () => { if (live) setStatus("open") },
      onClose: () => { if (live) setStatus("closed") },
    })

    return () => {
      live = false
      dispose()
    }
  }, [setStatus])

  return <>{children}</>
}
