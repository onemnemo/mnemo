import { activeRoute } from "@/app/tabs/model"
import { itemOfRoute, type ItemKind } from "@/app/tabs/route"
import { useTabs } from "@/app/tabs/store"

import type { Hit } from "./types"

const KEY = "mnemo.palette.recent"
export const RECENT_LIMIT = 8

export interface RecentRef {
  kind: ItemKind
  id: string
}

const KINDS: readonly string[] = ["note", "deck", "map"]

function isRef(value: unknown): value is RecentRef {
  if (typeof value !== "object" || value === null) return false
  const { kind, id } = value as Record<string, unknown>
  return typeof kind === "string" && KINDS.includes(kind) && typeof id === "string" && id.length > 0
}

export function readRecent(): RecentRef[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]")
    return Array.isArray(parsed) ? parsed.filter(isRef).slice(0, RECENT_LIMIT) : []
  } catch {
    return []
  }
}

function writeRecent(list: readonly RecentRef[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    // Non-fatal: the list still works for this session.
  }
}

export function pushRecent(list: readonly RecentRef[], ref: RecentRef): RecentRef[] {
  return [ref, ...list.filter((other) => !(other.kind === ref.kind && other.id === ref.id))].slice(0, RECENT_LIMIT)
}

export function resolveRecent(list: readonly RecentRef[], pool: readonly Hit[]): Hit[] {
  const byId = new Map(pool.map((hit) => [hit.id, hit]))
  return list.flatMap((ref) => {
    const hit = byId.get(`${ref.kind}:${ref.id}`)
    return hit ? [hit] : []
  })
}

/** Records every page, deck and map the active tab lands on. Returns the way to stop. */
export function startRecentRecording(): () => void {
  let last: string | null = null
  return useTabs.subscribe((state) => {
    if (!state.ready) return
    const route = activeRoute(state)
    if (route === last) return
    last = route
    const ref = route ? itemOfRoute(route) : null
    if (ref) writeRecent(pushRecent(readRecent(), ref))
  })
}
