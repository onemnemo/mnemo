import { useEffect } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import { onAppEvent } from "@/events/subscribers"
import { EventType } from "@/events/types"

import type { InboxItem, InboxView, ReportKind } from "./types"

export const inboxKey = ["inbox"] as const

export function useInboxQuery(view: InboxView, enabled = true) {
  return useQuery<InboxItem[], ApiError>({
    queryKey: [...inboxKey, view],
    queryFn: () => apiFetch<InboxItem[]>(`/inbox?view=${view}`),
    enabled,
  })
}

/** The host pushes a notice after every write, whichever window or source made it. */
export function useInboxEvents(): void {
  const client = useQueryClient()
  useEffect(
    () => onAppEvent(EventType.InboxChanged, () => void client.invalidateQueries({ queryKey: inboxKey })),
    [client],
  )
}

function useInboxMutation<TArgs = void>(mutationFn: (args: TArgs) => Promise<void>) {
  const client = useQueryClient()
  return useMutation<void, ApiError, TArgs>({
    mutationFn,
    onSuccess: () => client.invalidateQueries({ queryKey: inboxKey }),
  })
}

export const useMarkRead = () => useInboxMutation((id: string) => apiSend(`/inbox/${id}/read`, { method: "PUT" }))
export const useArchive = () => useInboxMutation((id: string) => apiSend(`/inbox/${id}/archive`, { method: "PUT" }))
export const useMarkAllRead = () => useInboxMutation(() => apiSend("/inbox/read-all", { method: "POST" }))
export const useArchiveRead = () => useInboxMutation(() => apiSend("/inbox/archive-read", { method: "POST" }))

/** Records an error the web caught as an inbox row. The title and detail arrive already worded. */
export function postInboxReport(report: { kind: ReportKind; title: string; detail: string | null }): Promise<void> {
  return apiSend("/inbox", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(report) })
}
