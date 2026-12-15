import { useEffect, type ReactNode } from "react"

import { dispatchAppEvent } from "./dispatch"
import { connectEventStream } from "./sse-client"
import { useEventStreamStore } from "./store"
import { EventType } from "./types"

// The stream is a side channel and never gates the UI.
export function EventStreamProvider({ children }: { children: ReactNode }) {
  const setStatus = useEventStreamStore((s) => s.setStatus)

  useEffect(() => {
    // The live flag keeps a discarded StrictMode connection from reaching the store.
    let live = true
    let opened = false

    const dispose = connectEventStream({
      onEvent: (event) => { if (live) dispatchAppEvent(event) },
      onOpen: () => {
        if (!live) return
        setStatus("open")
        // Notices may have been missed before a reconnect. The first connection has none to miss.
        if (opened) dispatchAppEvent({ type: EventType.Reconnected, data: null })
        opened = true
      },
      onClose: () => { if (live) setStatus("closed") },
    })

    return () => {
      live = false
      dispose()
    }
  }, [setStatus])

  return <>{children}</>
}
