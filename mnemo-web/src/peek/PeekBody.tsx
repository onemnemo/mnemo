import { lazyView } from "@/lib/lazy-view"

import type { PeekPageHead } from "./renderers/NotePeek"
import type { PeekItem } from "./store"

// Loaded on demand so ProseMirror stays out of the entry chunk.
const NotePeek = lazyView(() => import("./renderers/NotePeek").then((m) => m.NotePeek), Filler)
const MapPeek = lazyView(() => import("./renderers/MapPeek").then((m) => m.MapPeek), Filler)
const DeckPeek = lazyView(() => import("./renderers/DeckPeek").then((m) => m.DeckPeek), Filler)
const CardPeekPane = lazyView(() => import("./renderers/CardPeekPane").then((m) => m.CardPeekPane), Filler)

function Filler() {
  return <div className="min-h-0 flex-1" />
}

export function PeekBody({ item, refresh, head, databaseId }: { item: PeekItem; refresh: number; head?: PeekPageHead; databaseId?: string }) {
  return (
    <div data-peek-scroll className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
      {renderItem(item, refresh, head, databaseId)}
    </div>
  )
}

function renderItem(item: PeekItem, refresh: number, head?: PeekPageHead, databaseId?: string) {
  switch (item.kind) {
    case "note":
      return <NotePeek noteId={item.id} refresh={refresh} head={head} databaseId={databaseId} stepped={item.stepped} />
    case "map":
      return <MapPeek mapId={item.id} />
    case "deck":
      return <DeckPeek deckId={item.id} />
    case "card":
      return <CardPeekPane view={item.view} />
  }
}
