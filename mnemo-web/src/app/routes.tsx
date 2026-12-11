import type { ReactNode } from "react"

import { DEFAULT_ROUTE, isRouteKey, type RouteKey } from "@/app/route-keys"
import { canonicalRoute, routeKeyOf, routeParamsOf } from "@/app/tabs/route"
import { lazyView } from "@/lib/lazy-view"
import { OverviewRoute } from "@/overview/page/OverviewRoute"

// Overview stays in the entry chunk as the default route. Loaders and components share one import specifier so prefetch warms the same chunk.
const LOAD = {
  notes: () => import("@/notes/page/NotesRoute").then((m) => m.default),
  // Separate chunks so opening a map does not reload the gallery.
  mindmap: () => import("@/mindmap/page/MindmapRoute").then((m) => m.MindmapRoute),
  mindmapLibrary: () => import("@/mindmap/page/MindmapLibraryRoute").then((m) => m.MindmapLibraryRoute),
  flashcards: () => import("@/flashcards/library/LibraryPage").then((m) => m.LibraryPage),
  flashcardBrowse: () => import("@/flashcards/browse/BrowsePage").then((m) => m.BrowsePage),
  flashcardDeck: () => import("@/flashcards/deck/DeckPage").then((m) => m.DeckPage),
  flashcardSession: () => import("@/flashcards/session/SessionRoute").then((m) => m.SessionRoute),
  flashcardTest: () => import("@/flashcards/test/TestPage").then((m) => m.TestPage),
  trash: () => import("@/pages/TrashRoute").then((m) => m.TrashRoute),
}

function Blank() {
  return <div className="min-h-full" />
}

const PAGE = {
  notes: lazyView(LOAD.notes, Blank),
  mindmap: lazyView(LOAD.mindmap, Blank),
  mindmapLibrary: lazyView(LOAD.mindmapLibrary, Blank),
  flashcards: lazyView(LOAD.flashcards, Blank),
  flashcardBrowse: lazyView(LOAD.flashcardBrowse, Blank),
  flashcardDeck: lazyView(LOAD.flashcardDeck, Blank),
  flashcardSession: lazyView(LOAD.flashcardSession, Blank),
  flashcardTest: lazyView(LOAD.flashcardTest, Blank),
  trash: lazyView(LOAD.trash, Blank),
}

type PageRenderer = (params: readonly string[]) => ReactNode

const PAGES: Record<RouteKey, PageRenderer> = {
  overview: () => <OverviewRoute />,
  notes: (p) => <PAGE.notes noteId={p[0]} />,
  // One key with two pages because a second key would make every link pick one.
  mindmap: (p) =>
    p[0] ? <PAGE.mindmap key={p[0]} mapId={p[0]} /> : <PAGE.mindmapLibrary />,
  flashcards: () => <PAGE.flashcards />,
  "flashcard-browse": () => <PAGE.flashcardBrowse />,
  "flashcard-deck": (p) => <PAGE.flashcardDeck deckId={p[0]} />,
  "flashcard-session": (p) => <PAGE.flashcardSession deckId={p[0]} mode={p[1]} scope={p[2]} />,
  "flashcard-test": (p) => <PAGE.flashcardTest deckId={p[0]} />,
  trash: () => <PAGE.trash />,
}

// Keys absent here are already loaded.
const CHUNKS: Record<string, (params: readonly string[]) => Promise<unknown>> = {
  notes: LOAD.notes,
  mindmap: (p) => (p[0] ? LOAD.mindmap() : LOAD.mindmapLibrary()),
  flashcards: LOAD.flashcards,
  "flashcard-browse": LOAD.flashcardBrowse,
  "flashcard-deck": LOAD.flashcardDeck,
  "flashcard-session": LOAD.flashcardSession,
  "flashcard-test": LOAD.flashcardTest,
  trash: LOAD.trash,
}

export interface ResolvedRoute {
  key: string
  params: readonly string[]
  element: ReactNode
}

// Unknown routes fall back to the default so a wrong hash never blanks the shell.
function matchRoute(hash: string): { key: RouteKey; params: readonly string[] } {
  const route = canonicalRoute(hash)
  const key = routeKeyOf(route)
  return { key: isRouteKey(key) ? key : DEFAULT_ROUTE, params: routeParamsOf(route) }
}

export function resolveRoute(hash: string): ResolvedRoute {
  const { key, params } = matchRoute(hash)
  return { key, params, element: PAGES[key](params) }
}

// Nothing waits on the result. Routes already in the entry chunk do nothing.
export function warmRoute(hash: string): void {
  const { key, params } = matchRoute(hash)
  if (!Object.hasOwn(CHUNKS, key)) return
  void CHUNKS[key]?.(params)?.catch(() => {
    // The route retries the import when it renders so a failed warm is not reported.
  })
}
