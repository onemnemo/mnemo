import { DueBuckets } from "@/flashcards/deck/components/DueBuckets"
import { useQueryClient } from "@tanstack/react-query"
import { lazy, Suspense, useCallback, useEffect, useRef } from "react"

import type { DeckSummaryDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Skeleton } from "@/components/ui/skeleton"
import { deckKey, libraryKey } from "@/flashcards/api"
import { useDeckQuery } from "@/flashcards/deck/api"
import { useCardEditor } from "@/flashcards/editor/store"
import { useSession } from "@/flashcards/session/store"
import { formatCount, pluralKey } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import { closePeekForItem } from "../store"
import { openFullFromPeek } from "../usePeekSubject"
import { useDeckCardsPaged } from "./deck-cards-query"
import { DeckPeekCard } from "./DeckPeekCard"
import { setPeekStudy, useDeckStudy } from "./deck-study"

const SessionPage = lazy(() =>
  import("@/flashcards/session/SessionPage").then((m) => ({ default: m.SessionPage })),
)

/** How close to the end of the list the next page is asked for. */
const LOAD_AHEAD = "240px"

/** A deck in the peek: what it is, what it owes, and its cards to read. */
export function DeckPeek({ deckId }: { deckId: string }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const deck = useDeckQuery(deckId)
  const client = useQueryClient()
  const studying = useDeckStudy((s) => s.deckId === deckId)
  const sessionElsewhere = useSession((s) => s.status !== "idle") && !studying
  const openAdd = useCardEditor((s) => s.openAdd)
  const openEdit = useCardEditor((s) => s.openEdit)
  const cards = useDeckCardsPaged(deckId)

  const gone = deck.error?.status === 404
  useEffect(() => {
    if (gone) closePeekForItem("deck", deckId)
  }, [gone, deckId])

  // The session ends with the peek, so nothing may claim a study that is no longer running.
  useEffect(() => () => setPeekStudy(null), [])

  const views = cards.data?.pages.flatMap((page) => page.items) ?? []
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = cards
  const more = hasNextPage && !isFetchingNextPage

  const sentinel = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const node = sentinel.current
    if (!node || !more || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage()
      },
      { root: node.closest("[data-peek-scroll]"), rootMargin: LOAD_AHEAD },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [more, fetchNextPage, views.length])

  // Grades moved the counts, so the deck and the library are read again on the way out.
  const leaveStudy = useCallback(() => {
    setPeekStudy(null)
    void client.invalidateQueries({ queryKey: deckKey(deckId) })
    void client.invalidateQueries({ queryKey: libraryKey })
  }, [client, deckId])

  // The session store is shared with the study page, so a second session is not started over it.
  const study = () => (sessionElsewhere ? openFullFromPeek("flashcard-deck", deckId) : setPeekStudy(deckId))

  if (studying) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <Suspense fallback={null}>
          <SessionPage deckId={deckId} mode="review" scope="due" embedded={{ onExit: leaveStudy }} />
        </Suspense>
      </div>
    )
  }

  if (deck.isError && !gone) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 py-16 text-center">
        <h2 className="text-[14px] font-medium text-ink">{fc("DeckLoadFailedTitle")}</h2>
        <p className="text-[12.5px] text-ink-3">{fc("DeckLoadFailedHint")}</p>
        <Button variant="outline" onClick={() => void deck.refetch()}>
          {fc("Retry")}
        </Button>
      </div>
    )
  }

  if (!deck.data) {
    return (
      <div className="flex flex-col gap-2 px-7 pt-8">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-12 w-full rounded-lg" />
        ))}
      </div>
    )
  }

  return (
    <div className="flex flex-col px-7 pt-6 pb-10">
      <DeckHead deck={deck.data} onStudy={study} onAdd={() => openAdd(deckId)} />

      <p className="mt-8 mb-2 text-[13px] text-ink-3">{t("App", "PeekDeckCards")}</p>
      <div className="border-t border-line-soft" />

      <div className="flex flex-col">
        {views.map((view) => (
          <DeckPeekCard key={view.card.id} view={view} onEdit={(cardId) => openEdit(deckId, cardId)} />
        ))}
      </div>

      {cards.isSuccess && views.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon="common/book"
          title={fc("DeckEmptyTitle")}
          description={fc("DeckEmptyDescription")}
        />
      ) : null}

      {hasNextPage ? <div ref={sentinel} aria-hidden className="h-8 shrink-0" /> : null}
    </div>
  )
}

function DeckHead({ deck, onStudy, onAdd }: { deck: DeckSummaryDto; onStudy: () => void; onAdd: () => void }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const due = deck.dueCounts.total

  return (
    <header>
      <span className="grid size-9 place-items-center text-ink-icon">
        {deck.icon ? (
          <span aria-hidden className="text-[30px] leading-none">
            {deck.icon}
          </span>
        ) : (
          <AppIcon name="square-stack" size={32} strokeWidth={1.5} />
        )}
      </span>

      <h1 className="mt-3 text-[24px] leading-tight font-bold tracking-[-0.02em] break-words text-ink">{deck.name}</h1>

      <p className="mt-1.5 flex flex-wrap items-center gap-x-3 text-[13.5px] text-ink-3">
        <span>
          {fc(pluralKey({ one: "DeckCardCountOne", many: "DeckCardCountMany" }, deck.totalCards), {
            count: formatCount(deck.totalCards),
          })}
        </span>
        {due > 0 ? <DueBuckets counts={deck.dueCounts} /> : <span>{fc("DeckCaughtUp")}</span>}
      </p>

      <div className="mt-4 flex items-center gap-2">
        <Button
          disabled={deck.totalCards === 0 || (due === 0 && deck.lastStudied !== null)}
          icon={<AppIcon name="common/play-filled" size={12} />}
          onClick={onStudy}
        >
          {fc("Study")}
        </Button>
        <Button variant="outline" icon={<AppIcon name="plus" size={14} strokeWidth={1.9} />} onClick={onAdd}>
          {fc("AddCard")}
        </Button>
      </div>
    </header>
  )
}
