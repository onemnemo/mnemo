// Every module except Overview loads on demand so a window resuming on a deck would otherwise wait.

import { queryClient } from "@/app/query-client"
import { DEFAULT_ROUTE } from "@/app/route-keys"
import { warmRoute } from "@/app/routes"
import { currentRoute, activeTab } from "@/app/tabs/model"
import { itemOfRoute, routeHash } from "@/app/tabs/route"
import { useTabs } from "@/app/tabs/store"
import { launchModel } from "@/app/tabs/sync"
import { deckQueryOptions } from "@/flashcards/deck/api"
import { whenIdle } from "@/lib/idle"
import { mindmapQueryOptions } from "@/mindmap/api"
import { isNoteSaving, noteQueryOptions } from "@/notes/api"

type Schedule = (run: () => void) => () => void

const never: Schedule = () => () => {}

// Off under test because nothing in jsdom waits on the results.
const DEFAULT_SCHEDULE: Schedule = import.meta.env.MODE === "test" ? never : whenIdle

function warmLikelyRoutes(): void {
  const showing = activeTab(launchModel(window.location.hash))
  const route = showing ? currentRoute(showing) : null
  if (route && route !== DEFAULT_ROUTE) warmRoute(`#/${route}`)
}

export function startRoutePrefetch(schedule: Schedule = DEFAULT_SCHEDULE): () => void {
  return schedule(warmLikelyRoutes)
}

// Code and data for a page about to open.
export function warmTabRoute(route: string): void {
  warmRoute(routeHash(route))
  warmTabData(route)
}

// Data only. Loading code for pages that may not open made maps open slower.
export function warmTabData(route: string): void {
  const item = itemOfRoute(route)
  if (!item) return
  // A write in flight must not be answered with a stale read.
  const showing = activeTab(useTabs.getState())
  const current = showing ? itemOfRoute(currentRoute(showing)) : null
  if (current?.kind === item.kind && current.id === item.id) return
  if (queryClient.isMutating() > 0 || (item.kind === "note" && isNoteSaving(item.id))) return
  // A failed warm is not reported because the page asks again and reports its own error.
  if (item.kind === "note") void queryClient.prefetchQuery(noteQueryOptions(item.id))
  else if (item.kind === "deck") void queryClient.prefetchQuery(deckQueryOptions(item.id))
  else void queryClient.prefetchQuery(mindmapQueryOptions(item.id))
}
