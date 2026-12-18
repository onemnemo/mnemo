import { useCallback } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { apiFetch, apiSend, ApiError } from "@/api/client"
import type { OverviewLayoutDto, StatRecordDto, StudyDayDto } from "@/api/types"

export const overviewKey = ["overview"] as const
export const layoutKey = [...overviewKey, "layout"] as const
export const statRecordKey = (ns: string, kind: string, key: string) =>
  [...overviewKey, "stat", ns, kind, key] as const
export const statRecordsKey = (ns: string, kind: string, limit: number, descending: boolean) =>
  [...overviewKey, "stats", ns, kind, limit, descending] as const
export const statDailyKey = (ns: string, kind: string, from: string, to: string) =>
  [...overviewKey, "daily", ns, kind, from, to] as const
export const studyDayKeyQuery = [...overviewKey, "study-day"] as const
const LAYOUT_STALE_MS = 5 * 60_000

// Partial sets are never cached. Every deck read shares one key.
export const deckFanOutRoot = (name: string) => [...overviewKey, "decks", name] as const
export const deckFanOutKey = (name: string, deckIds: readonly string[]) =>
  [...deckFanOutRoot(name), deckIds.join(",")] as const

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }
}

// Null goes in a 200 body because an empty 204 would fail the parser. A throw never means no board.
export function loadOverviewLayout(): Promise<OverviewLayoutDto | null> {
  return apiFetch<OverviewLayoutDto | null>("/overview/layout")
}

// Only empty means never saved. A falsy check on data would show an empty board over an unreadable one.
export type OverviewBoard =
  | { kind: "loading" }
  | { kind: "loaded"; layout: OverviewLayoutDto }
  | { kind: "empty" }
  | { kind: "error"; error: ApiError }

export type OverviewLayoutQueryState =
  | { status: "pending" }
  | { status: "error"; error: ApiError }
  | { status: "success"; data: OverviewLayoutDto | null }

export function toOverviewBoard(query: OverviewLayoutQueryState): OverviewBoard {
  switch (query.status) {
    case "pending":
      return { kind: "loading" }
    case "error":
      return { kind: "error", error: query.error }
    case "success":
      // An empty widget list is a cleared board and stays loaded.
      return query.data === null ? { kind: "empty" } : { kind: "loaded", layout: query.data }
  }
}

export interface OverviewBoardResult {
  board: OverviewBoard
  // A retry that fails the same way leaves status unchanged. Each settled fetch needs a value that moves.
  settledAt: number
  retry: () => void
  // Without this a stale null would show an empty board over a saved one on remount.
  publish: (layout: OverviewLayoutDto) => void
}

export function useOverviewBoard(): OverviewBoardResult {
  const client = useQueryClient()
  const query = useQuery<OverviewLayoutDto | null, ApiError>({
    queryKey: layoutKey,
    queryFn: loadOverviewLayout,
    // Only this window writes the board. Every write invalidates or publishes it.
    staleTime: LAYOUT_STALE_MS,
  })

  // Stable so the save sink the store installs once is not reinstalled on each render.
  const retry = useCallback(() => void client.invalidateQueries({ queryKey: layoutKey }), [client])
  const publish = useCallback((layout: OverviewLayoutDto) => void client.setQueryData(layoutKey, layout), [client])

  return {
    board: toOverviewBoard(query),
    settledAt: Math.max(query.dataUpdatedAt, query.errorUpdatedAt),
    retry,
    publish,
  }
}

// Null is normal because no record is written for a day without study.
export function useStatRecord(ns: string, kind: string, key: string) {
  return useQuery<StatRecordDto | null, ApiError>({
    queryKey: statRecordKey(ns, kind, key),
    queryFn: () => {
      const query = new URLSearchParams({ ns, kind, key })
      return apiFetch<StatRecordDto | null>(`/stats/record?${query}`)
    },
  })
}

// The limit matches the desktop widgets so both read the same rows.
export function useStatRecords(ns: string, kind: string, limit: number, descending: boolean) {
  return useQuery<StatRecordDto[], ApiError>({
    queryKey: statRecordsKey(ns, kind, limit, descending),
    queryFn: () => {
      const query = new URLSearchParams({ ns, kind, limit: String(limit), desc: String(descending) })
      return apiFetch<StatRecordDto[]>(`/stats/records?${query}`)
    },
  })
}

// A disabled read stays pending forever. Callers must leave it out of their own loading rule.
export function useStatDaily(ns: string, kind: string, from: string, to: string, enabled = true) {
  return useQuery<StatRecordDto[], ApiError>({
    queryKey: statDailyKey(ns, kind, from, to),
    queryFn: () => {
      const query = new URLSearchParams({ ns, kind, from, to })
      return apiFetch<StatRecordDto[]>(`/stats/daily?${query}`)
    },
    enabled,
  })
}

// Held for the session. A boundary that moved mid-render would swap rows under a chart.
export function useStudyDay() {
  return useQuery<StudyDayDto, ApiError>({
    queryKey: studyDayKeyQuery,
    queryFn: () => apiFetch<StudyDayDto>("/stats/day"),
    staleTime: Infinity,
  })
}

// Only the layout key is invalidated. The module root would refetch every widget on each drag.
export function useSaveOverviewLayout() {
  const client = useQueryClient()
  return useMutation<void, ApiError, OverviewLayoutDto>({
    mutationFn: (layout) => apiSend("/overview/layout", { ...json(layout), method: "PUT" }),
    onSuccess: () => client.invalidateQueries({ queryKey: layoutKey }),
    // Autosave reports its own failure in board wording.
    meta: { silentError: true },
  })
}
