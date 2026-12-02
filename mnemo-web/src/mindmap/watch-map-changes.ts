import type { QueryClient } from "@tanstack/react-query"

import { onAppEvent } from "@/events/subscribers"
import { EventType, type MindmapChangedEventData } from "@/events/types"

import { mapKey } from "./api"
import type { MindmapDocument } from "./model/document"

/**
 * Marks a cached map stale when the host reports a newer revision. A map changed while closed is then
 * read again on the next open. Sends no request.
 */
export function watchMapChanges(client: QueryClient): () => void {
  return onAppEvent(EventType.MindmapChanged, (event) => {
    const notice = event.data as MindmapChangedEventData
    const key = mapKey(notice.mapId)
    const query = client.getQueryCache().find<MindmapDocument>({ queryKey: key, exact: true })
    if (!query) return
    const held = query.state.data?.revision
    if (held !== undefined && held >= notice.revision) return
    // A read already in flight is dropped by the query client's guard on invalidation.
    void client.invalidateQueries({ queryKey: key, exact: true, refetchType: "none" })
  })
}
