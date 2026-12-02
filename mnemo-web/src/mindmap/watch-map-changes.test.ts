import { QueryClient, QueryObserver } from "@tanstack/react-query"
import { afterEach, describe, expect, it } from "vitest"

import { dropReadsOvertakenByWrites } from "@/app/query-client"
import { notifySubscribers, resetSubscribersForTests } from "@/events/subscribers"
import { EventType } from "@/events/types"

import { mapKey } from "./api"
import { watchMapChanges } from "./watch-map-changes"

function changed(mapId: string, revision: number): void {
  notifySubscribers({ type: EventType.MindmapChanged, data: { mapId, revision, baseRevision: revision - 1, kind: "edited" } })
}

function held(revision: number): QueryClient {
  const client = new QueryClient()
  client.setQueryData(mapKey("m1"), { id: "m1", revision })
  return client
}

afterEach(() => resetSubscribersForTests())

describe("map change events", () => {
  it("marks a held map stale when the host has a newer revision", () => {
    const client = held(3)
    watchMapChanges(client)

    changed("m1", 4)

    expect(client.getQueryState(mapKey("m1"))?.isInvalidated).toBe(true)
  })

  it("leaves a map alone that already holds the revision", () => {
    const client = held(4)
    watchMapChanges(client)

    changed("m1", 4)

    expect(client.getQueryState(mapKey("m1"))?.isInvalidated).toBe(false)
  })

  it("sends no request, even for a map on screen", () => {
    const client = held(3)
    let reads = 0
    const observer = new QueryObserver(client, { queryKey: mapKey("m1"), queryFn: () => ++reads, staleTime: Infinity })
    const unsubscribe = observer.subscribe(() => {})
    watchMapChanges(client)

    changed("m1", 4)

    expect(reads).toBe(0)
    unsubscribe()
  })

  it("ignores maps it does not hold", () => {
    const client = held(3)
    watchMapChanges(client)

    changed("m2", 9)

    expect(client.getQueryState(mapKey("m2"))).toBeUndefined()
  })

  it("drops an unwatched read that started before the change, then marks the map stale", async () => {
    const client = held(3)
    dropReadsOvertakenByWrites(client)
    let finish: (value: unknown) => void = () => {}
    void client.prefetchQuery({ queryKey: mapKey("m1"), queryFn: () => new Promise((resolve) => (finish = resolve)) })
    watchMapChanges(client)

    changed("m1", 4)
    finish({ id: "m1", revision: 3 })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(client.getQueryState(mapKey("m1"))?.isInvalidated).toBe(true)
  })

  it("stops listening once called off", () => {
    const client = held(3)
    watchMapChanges(client)()

    changed("m1", 4)

    expect(client.getQueryState(mapKey("m1"))?.isInvalidated).toBe(false)
  })
})
