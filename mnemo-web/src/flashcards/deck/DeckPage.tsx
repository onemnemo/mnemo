import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import type { CardViewDto } from "@/api/types"
import { navigate } from "@/app/router"
import { useTabScroll } from "@/app/tabs/scroll"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { CardMovePicker, type MoveChoice } from "@/flashcards/components/CardMovePicker"
import { deckOptions } from "@/flashcards/editor/deck-options"
import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"
import { useUndoDelete } from "@/trash/undo"

import { useDecksQuery, useFoldersQuery } from "../api"
import { useCardEditor } from "../editor/store"
import { RescheduleDialog } from "../reschedule/RescheduleDialog"
import {
  useCardTagsQuery,
  useCardsQuery,
  useDeckQuery,
  useDeleteCards,
  useFlagCards,
  useMoveCards,
  useSuspendCards,
  useTagCards,
} from "./api"
import { PAGE_SIZE, SEARCH_DEBOUNCE_MS } from "./cards"
import { lapsesBounds } from "./filters"
import { CardTable } from "./components/CardTable"
import type { CardRowActions } from "./components/CardRow"
import { DeckHeader } from "./components/DeckHeader"
import { CardTableSkeleton, DeckHeaderSkeleton, DeckToolbarSkeleton } from "./components/DeckSkeleton"
import { DeckToolbar } from "./components/DeckToolbar"
import { SelectionBar } from "./components/SelectionBar"
import { useDeckView } from "./store"
import { useIntroductionDays } from "./useIntroductionDays"

export function DeckPage({ deckId }: { deckId?: string }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const undo = useUndoDelete()

  const scrollRef = useRef<HTMLDivElement>(null)
  useTabScroll(scrollRef)
  const openDeck = useDeckView((s) => s.openDeck)
  const search = useDeckView((s) => s.search)
  const commitSearch = useDeckView((s) => s.commitSearch)
  const query = useDeckView((s) => s.query)
  const stateFilter = useDeckView((s) => s.stateFilter)
  const tagFilter = useDeckView((s) => s.tagFilter)
  const typeFilter = useDeckView((s) => s.typeFilter)
  const lapsesFilter = useDeckView((s) => s.lapsesFilter)
  const sortDescending = useDeckView((s) => s.sortDescending)
  const offset = useDeckView((s) => s.offset)
  const selected = useDeckView((s) => s.selected)
  const clearSelection = useDeckView((s) => s.clearSelection)
  const openAdd = useCardEditor((s) => s.openAdd)
  const openEdit = useCardEditor((s) => s.openEdit)

  // The cards the reschedule dialog is open for, or null while it is closed.
  const [rescheduling, setRescheduling] = useState<CardViewDto[] | null>(null)

  useEffect(() => {
    if (deckId) openDeck(deckId)
  }, [deckId, openDeck])

  // Debounced so a fast typist issues one request, not one per keystroke.
  useEffect(() => {
    const timer = setTimeout(commitSearch, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [search, commitSearch])

  const id = deckId ?? ""
  const deck = useDeckQuery(id)
  const decks = useDecksQuery()
  const folders = useFoldersQuery()
  const tags = useCardTagsQuery(id)
  const lapses = lapsesBounds(lapsesFilter)
  const cards = useCardsQuery(id, {
    text: query,
    state: stateFilter,
    tag: tagFilter,
    type: typeFilter,
    minLapses: lapses.min,
    maxLapses: lapses.max,
    sort: "due",
    sortDescending,
    offset,
    limit: PAGE_SIZE,
  })

  const deleteCards = useDeleteCards(id)
  const moveCards = useMoveCards(id)
  const suspendCards = useSuspendCards(id)
  const flagCards = useFlagCards(id)
  const tagCards = useTagCards(id)

  // A deck that has been deleted (in another window, or by this page's own menu)
  // sends you back to the library rather than showing an error.
  const missing = !deckId || deck.error?.status === 404
  useEffect(() => {
    if (missing) navigate("flashcards", { replace: true })
  }, [missing])

  const page = cards.data
  const introDays = useIntroductionDays(deck.data, page?.items ?? [])
  const moveTargets = useMemo(
    () => (decks.data ?? []).filter((d) => d.id !== id).sort((a, b) => a.name.localeCompare(b.name)),
    [decks.data, id],
  )
  const moveOptions = useMemo(() => deckOptions(moveTargets, folders.data ?? []), [moveTargets, folders.data])

  // Rounded up to the minute so memoized rows keep still and a card due now still reads due today.
  const now = Math.ceil(Date.now() / 60_000) * 60_000

  const selectedViews = useMemo(
    () => (page?.items ?? []).filter((item) => selected.has(item.card.id)),
    [page, selected],
  )
  const selectedIds = selectedViews.map((item) => item.card.id)

  // A context menu action on a single unselected row must not disturb an
  // unrelated multi-selection sitting elsewhere on the page, so the selection
  // only clears when the ids the action just touched were part of it.
  const run = async (ids: string[], action: Promise<unknown>) => {
    await action
    if (ids.some((cardId) => selected.has(cardId))) clearSelection()
  }

  // Beside `run` rather than through it: it clears the selection on the same rule, but the
  // answer is the undoable batch and `run` has nowhere to put one.
  const removeCards = async (ids: string[]) => {
    const action = await deleteCards.mutateAsync(ids)
    if (ids.some((cardId) => selected.has(cardId))) clearSelection()
    undo(action)
  }

  const rescheduleRow = (cardId: string) => {
    const view = page?.items.find((item) => item.card.id === cardId)
    if (view) setRescheduling([view])
  }

  // The toast repeats the dialog's own sentence rather than inventing a second, shorter one
  // that could drift out of agreement with it.
  const rescheduled = (summary: string) => {
    toast.success(fc("RescheduleDoneTitle"), { description: summary })
    if (rescheduling?.some((view) => selected.has(view.card.id))) clearSelection()
  }

  // The card whose deck picker is open from its context menu, and where the menu was.
  const [choosing, setChoosing] = useState<MoveChoice | null>(null)
  const closePicker = useCallback(() => setChoosing(null), [])

  // Stable identity so a selection change re-renders only the rows whose box changed.
  const handlers: CardRowActions = {
    onEdit: (cardId) => openEdit(id, cardId),
    onFlag: (cardId, value) => void run([cardId], flagCards.mutateAsync({ cardIds: [cardId], value })),
    onSuspend: (cardId, value) => void run([cardId], suspendCards.mutateAsync({ cardIds: [cardId], value })),
    onChooseDeck: (cardId, at) => setChoosing({ cardId, deckId: id, at }),
    onReschedule: rescheduleRow,
    onDelete: (cardId) => void removeCards([cardId]),
  }
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers
  const actions = useMemo<CardRowActions>(
    () => ({
      onEdit: (...a) => handlersRef.current.onEdit(...a),
      onFlag: (...a) => handlersRef.current.onFlag(...a),
      onSuspend: (...a) => handlersRef.current.onSuspend(...a),
      onChooseDeck: (...a) => handlersRef.current.onChooseDeck(...a),
      onReschedule: (...a) => handlersRef.current.onReschedule(...a),
      onDelete: (...a) => handlersRef.current.onDelete(...a),
    }),
    [],
  )

  if (missing) return null

  const filtered =
    stateFilter !== "all" ||
    tagFilter !== null ||
    typeFilter !== null ||
    lapsesFilter !== "any" ||
    query.trim().length > 0
  const hasRows = (page?.items.length ?? 0) > 0
  const loaded = cards.isSuccess
  const showEmpty = loaded && !hasRows && !filtered
  const showNoResults = loaded && !hasRows && filtered

  return (
    // The page owns its scrolling rather than the shell, so the selection bar can
    // sit against the bottom of the window instead of the bottom of the table.
    <div className="relative flex h-full flex-col">
      <div ref={scrollRef} className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1080px] px-8 pt-6 pb-20">
          <button
            type="button"
            onClick={() => navigate("flashcards")}
            className="-ml-1.5 flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[12.5px] text-ink-3 transition-colors hover:bg-frame-hover hover:text-ink"
          >
            <AppIcon name="arrow-left" size={14} strokeWidth={1.8} />
            {fc("AllDecks")}
          </button>

          {deck.isError ? (
            <div className="mx-auto flex max-w-[360px] flex-col items-center gap-3 py-16 text-center">
              <div className="grid size-14 place-items-center rounded-xl bg-canvas text-ink-icon shadow-[0_0_0_1px_var(--line)]">
                <AppIcon name="triangle-alert" size={22} strokeWidth={1.5} />
              </div>
              <div>
                <h2 className="text-[14px] font-medium text-ink">{fc("DeckLoadFailedTitle")}</h2>
                <p className="mt-0.5 text-[12.5px] text-ink-3">{fc("DeckLoadFailedHint")}</p>
              </div>
              <Button variant="outline" className="mt-1" onClick={() => void deck.refetch()}>
                {fc("Retry")}
              </Button>
            </div>
          ) : !deck.data ? (
            <>
              <DeckHeaderSkeleton />
              <DeckToolbarSkeleton />
              <CardTableSkeleton />
            </>
          ) : (
            <>
              <DeckHeader deck={deck.data} />

              {!showEmpty ? <DeckToolbar knownTags={tags.data ?? []} /> : null}

              {hasRows && page ? (
                <CardTable
                  page={page}
                  deckTotal={deck.data.totalCards}
                  canMove={moveTargets.length > 0}
                  now={now}
                  introDays={introDays}
                  actions={actions}
                />
              ) : null}

              {cards.isPending && !hasRows ? <CardTableSkeleton /> : null}

              {cards.isError && !hasRows ? (
                <div className="mx-auto flex max-w-[360px] flex-col items-center gap-3 py-16 text-center">
                  <h2 className="text-[14px] font-medium text-ink">{fc("DeckLoadFailedTitle")}</h2>
                  <p className="text-[12.5px] text-ink-3">{fc("DeckLoadFailedHint")}</p>
                  <Button variant="outline" onClick={() => void cards.refetch()}>
                    {fc("Retry")}
                  </Button>
                </div>
              ) : null}

              {showEmpty ? (
                <EmptyState
                  className="mt-12"
                  icon="common/book"
                  title={fc("DeckEmptyTitle")}
                  description={fc("DeckEmptyDescription")}
                  action={
                    <Button size="sm" onClick={() => openAdd(id)}>
                      {fc("DeckAddCards")}
                    </Button>
                  }
                />
              ) : null}

              {showNoResults ? (
                <EmptyState
                  className="mt-12"
                  icon="common/search"
                  title={fc("NoResultsTitle")}
                  description={fc("DeckNoResultsDescription")}
                />
              ) : null}
            </>
          )}
        </div>
      </div>

      {selectedIds.length > 0 ? (
        <SelectionBar
          count={selectedIds.length}
          allSuspended={selectedViews.every((item) => item.card.state === "suspended")}
          allFlagged={selectedViews.every((item) => item.card.isFlagged)}
          moveTargets={moveOptions}
          onMove={(targetDeckId) =>
            void run(selectedIds, moveCards.mutateAsync({ cardIds: selectedIds, targetDeckId }))
          }
          onTag={(tag) => void run(selectedIds, tagCards.mutateAsync({ cardIds: selectedIds, tag }))}
          onSuspend={(value) => void run(selectedIds, suspendCards.mutateAsync({ cardIds: selectedIds, value }))}
          onFlag={(value) => void run(selectedIds, flagCards.mutateAsync({ cardIds: selectedIds, value }))}
          onReschedule={() => setRescheduling(selectedViews)}
          onDelete={() => void removeCards(selectedIds)}
          onClear={clearSelection}
        />
      ) : null}

      <CardMovePicker
        choosing={choosing}
        cards={page?.items}
        options={moveOptions}
        label={fc("MoveToDeck")}
        onClose={closePicker}
        onMove={(cardId, targetDeckId) => void run([cardId], moveCards.mutateAsync({ cardIds: [cardId], targetDeckId }))}
      />

      {rescheduling ? (
        <RescheduleDialog views={rescheduling} onClose={() => setRescheduling(null)} onApplied={rescheduled} />
      ) : null}
    </div>
  )
}
