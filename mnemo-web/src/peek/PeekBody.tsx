import { lazy, Suspense } from "react"

import type { PeekPageHead } from "./renderers/NotePeek"
import type { PeekItem } from "./store"

// Loaded on demand so ProseMirror stays out of the entry chunk.
const NotePeek = lazy(() => import("./renderers/NotePeek").then((m) => ({ default: m.NotePeek })))
const CardPeekPane = lazy(() =>
  import("./renderers/CardPeekPane").then((m) => ({ default: m.CardPeekPane })),
)

export function PeekBody({ item, refresh, head }: { item: PeekItem; refresh: number; head?: PeekPageHead }) {
  return (
    <div data-peek-scroll className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
      <Suspense fallback={<div className="min-h-0 flex-1" />}>{renderItem(item, refresh, head)}</Suspense>
    </div>
  )
}

function renderItem(item: PeekItem, refresh: number, head?: PeekPageHead) {
  switch (item.kind) {
    case "note":
      return <NotePeek noteId={item.id} refresh={refresh} head={head} />
    case "card":
      return <CardPeekPane view={item.view} />
  }
}
