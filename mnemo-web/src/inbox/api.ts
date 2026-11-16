import { useEffect } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import { onAppEvent } from "@/events/subscribers"
import { EventType } from "@/events/types"

import type { InboxItem, InboxView } from "./types"

export const inboxKey = ["inbox"] as const

function post(): RequestInit {
  return { method: "POST" }
}

function put(): RequestInit {
  return { method: "PUT" }
}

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

export const useMarkRead = () => useInboxMutation((id: string) => apiSend(`/inbox/${id}/read`, put()))
export const useArchive = () => useInboxMutation((id: string) => apiSend(`/inbox/${id}/archive`, put()))
export const useMarkAllRead = () => useInboxMutation(() => apiSend("/inbox/read-all", post()))
export const useArchiveRead = () => useInboxMutation(() => apiSend("/inbox/archive-read", post()))
