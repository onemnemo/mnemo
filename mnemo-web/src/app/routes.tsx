import { lazy, Suspense, type ReactNode } from "react"

import { DEFAULT_ROUTE, isRouteKey, type RouteKey } from "@/app/route-keys"
import { canonicalRoute, routeKeyOf, routeParamsOf } from "@/app/tabs/route"
import { OverviewRoute } from "@/overview/page/OverviewRoute"

// Overview stays in the entry chunk as the default route. Loaders and components share one import specifier so prefetch warms the same chunk.
const LOAD = {
  notes: () => import("@/notes/page/NotesRoute"),
  // Separate chunks so opening a map does not reload the gallery.
  mindmap: () => import("@/mindmap/page/MindmapRoute").then((m) => ({ default: m.MindmapRoute })),
  mindmapLibrary: () =>
    import("@/mindmap/page/MindmapLibraryRoute").then((m) => ({ default: m.MindmapLibraryRoute })),
  flashcards: () =>
    import("@/flashcards/library/LibraryPage").then((m) => ({ default: m.LibraryPage })),
  flashcardBrowse: () =>
    import("@/flashcards/browse/BrowsePage").then((m) => ({ default: m.BrowsePage })),
  flashcardDeck: () => import("@/flashcards/deck/DeckPage").then((m) => ({ default: m.DeckPage })),
  flashcardSession: () =>
    import("@/flashcards/session/SessionRoute").then((m) => ({ default: m.SessionRoute })),
  flashcardTest: () => import("@/flashcards/test/TestPage").then((m) => ({ default: m.TestPage })),
  trash: () => import("@/pages/TrashRoute").then((m) => ({ default: m.TrashRoute })),
}

const PAGE = {
  notes: lazy(LOAD.notes),
  mindmap: lazy(LOAD.mindmap),
  mindmapLibrary: lazy(LOAD.mindmapLibrary),
  flashcards: lazy(LOAD.flashcards),
  flashcardBrowse: lazy(LOAD.flashcardBrowse),
  flashcardDeck: lazy(LOAD.flashcardDeck),
  flashcardSession: lazy(LOAD.flashcardSession),
  flashcardTest: lazy(LOAD.flashcardTest),
  trash: lazy(LOAD.trash),
}

type PageRenderer = (params: readonly string[]) => ReactNode

const PAGES: Record<RouteKey, PageRenderer> = {
  overview: () => <OverviewRoute />,
  notes: (p) => (
    <Suspense fallback={<div className="min-h-full" />}>
      <PAGE.notes noteId={p[0]} />
    </Suspense>
  ),
  // One key with two pages because a second key would make every link pick one.
  mindmap: (p) =>
    p[0] ? (
      <Suspense fallback={<div className="min-h-full" />}>
        <PAGE.mindmap key={p[0]} mapId={p[0]} />
      </Suspense>
    ) : (
      <Suspense fallback={<div className="min-h-full" />}>
        <PAGE.mindmapLibrary />
      </Suspense>
    ),
  flashcards: () => (
    <Suspense fallback={<div className="min-h-full" />}>
      <PAGE.flashcards />
    </Suspense>
  ),
  "flashcard-browse": () => (
    <Suspense fallback={<div className="min-h-full" />}>
      <PAGE.flashcardBrowse />
    </Suspense>
  ),
  "flashcard-deck": (p) => (
    <Suspense fallback={<div className="min-h-full" />}>
      <PAGE.flashcardDeck deckId={p[0]} />
    </Suspense>
  ),
  "flashcard-session": (p) => (
    <Suspense fallback={<div className="min-h-full" />}>
      <PAGE.flashcardSession deckId={p[0]} mode={p[1]} scope={p[2]} />
    </Suspense>
  ),
  "flashcard-test": (p) => (
    <Suspense fallback={<div className="min-h-full" />}>
      <PAGE.flashcardTest deckId={p[0]} />
    </Suspense>
  ),
  trash: () => (
    <Suspense fallback={<div className="min-h-full" />}>
      <PAGE.trash />
    </Suspense>
  ),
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
