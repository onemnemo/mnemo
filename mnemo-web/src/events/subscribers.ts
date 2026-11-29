// These events depend on the open page. The dispatcher does not handle them.

import type { AppEvent } from "./types"

type Subscriber = (event: AppEvent) => void

const byType = new Map<string, Set<Subscriber>>()

export function onAppEvent(type: string, subscriber: Subscriber): () => void {
  const existing = byType.get(type) ?? new Set<Subscriber>()
  existing.add(subscriber)
  byType.set(type, existing)

  return () => {
    const current = byType.get(type)
    if (!current) {
      return
    }
    current.delete(subscriber)
    if (current.size === 0) {
      byType.delete(type)
    }
  }
}

export function notifySubscribers(event: AppEvent): void {
  const subscribers = byType.get(event.type)
  if (!subscribers) {
    return
  }

  // Copied before iterating so a subscriber can unsubscribe itself during notify.
  for (const subscriber of [...subscribers]) {
    subscriber(event)
  }
}

export function resetSubscribersForTests(): void {
  byType.clear()
}
