import { completeShutdown } from "@/app/shutdown"
import { useToastStore } from "@/stores/toast"

import { notifySubscribers } from "./subscribers"
import { EventType, type AppEvent, type ShutdownEventData, type ToastEventData } from "./types"

// Payloads are trusted because they come from the same-origin loopback host.
export function dispatchAppEvent(event: AppEvent): void {
  switch (event.type) {
    case EventType.Toast: {
      const toast = event.data as ToastEventData
      useToastStore.getState().spawn(toast.type, toast.title, {
        description: toast.description ?? undefined,
        durationMs: toast.durationMs,
      })
      break
    }
    case EventType.Shutdown:
      // Not awaited because the dispatcher is synchronous.
      void completeShutdown((event.data as ShutdownEventData | undefined)?.graceMs)
      break
    case EventType.Hello:
      // Handshake only. The provider's onOpen sets the status.
      break
    default:
      break
  }

  notifySubscribers(event)
}
