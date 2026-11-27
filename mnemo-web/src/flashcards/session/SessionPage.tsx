import { useCallback, useEffect, useRef, useState } from "react"

import { ApiError } from "@/api/client"
import type { SessionMode, SessionScope } from "@/api/types"
import { navigate } from "@/app/router"
import { onShutdown } from "@/app/shutdown"
import { useFlagCards } from "@/flashcards/deck/api"
import { useCardEditor } from "@/flashcards/editor/store"
import { canShowMasks, occlusionOf } from "@/flashcards/occlusion/card"
import { StudyAnnouncer, useStudyAnnouncer } from "@/flashcards/study-announcer"
import { useT } from "@/i18n/useT"
import { useLocalActions } from "@/keybinds/local"
import { dialog } from "@/stores/dialog"

import { fetchCard } from "./api"
import { CardSurface } from "./components/CardSurface"
import { EndPanel } from "./components/EndPanel"
import { GradeRow } from "./components/GradeRow"
import { PostRevealHint, PreRevealHint } from "./components/KeyHints"
import { RevealBar } from "./components/RevealBar"
import { SessionTopbar } from "./components/SessionTopbar"
import { StudyFrame } from "./components/StudyFrame"
import { BetweenDecks } from "./components/between/BetweenDecks"
import { BetweenFooter } from "./components/between/BetweenFooter"
import type { RunControls } from "./run"
import { aheadDaysOf, isActive, isAllCaughtUp } from "./session"
import { shownCard, useSession, type SessionState } from "./store"
import { useSessionKeys } from "./useSessionKeys"

const AUTO_REVEAL_SECONDS: Record<string, number> = { "five-seconds": 5, "ten-seconds": 10 }

/**
 * Identifies one showing of a card: the card and how many grades the session has taken so far,
 * which moves on every grade and undo even when the same card comes straight back.
 */
function cardViewKey(state: Pick<SessionState, "overlays" | "session">): string | null {
  const card = shownCard(state)
  return card ? `${card.id}:${state.session?.graded ?? 0}` : null
}

/**
 * The review and cram study screen. The queue, the scheduling and the undo stack all live in the
 * server-held session; this drives it and owns only what the server has no view on: whether the
 * answer is showing, the auto-reveal countdown, and the keyboard.
 */
export function SessionPage({
  deckId,
  mode,
  scope,
  embedded,
  run,
}: {
  deckId?: string
  mode?: string
  scope?: string
  /** Set when the session runs inside a panel: leaving calls this, and keys act only while focus is in the panel. */
  embedded?: { onExit: () => void }
  run?: RunControls
}) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)
  const root = useRef<HTMLDivElement>(null)
  const exitRef = useRef(embedded?.onExit)
  exitRef.current = embedded?.onExit
  const runRef = useRef(run)
  runRef.current = run
  const stored = useSession((s) => s.session)
  // One commit after a run moves on, the store still holds the last deck's session.
  const session = stored && (!deckId || stored.deckId === deckId) ? stored : null
  const status = useSession((s) => s.status)
  const revealed = useSession((s) => s.revealed)
  const card = useSession(shownCard)
  const overlays = useSession((s) => s.overlays)
  const busy = useSession((s) => s.busy)

  const editorTarget = useCardEditor((s) => s.target)
  const openEdit = useCardEditor((s) => s.openEdit)
  const flagCards = useFlagCards(deckId ?? "")
  const actionFor = useLocalActions("flashcards-session")
  const occlusion = card ? occlusionOf(card) : null
  const [masks, setMasks] = useState<{ key: string | null; on: boolean }>({ key: null, on: false })
  // Bumped when the editor closes, so a card that was zoomed before an edit comes back fitted.
  const [editCount, setEditCount] = useState(0)
  const cardKey = cardViewKey({ session, overlays })
  const viewKey = cardKey === null ? null : `${cardKey}:${String(editCount)}`
  // A new card, or the same card coming round again, starts with its masks covered.
  if (masks.key !== viewKey) setMasks({ key: viewKey, on: false })
  const showMasks = masks.on && masks.key === viewKey
  const { message: announcement, announce } = useStudyAnnouncer()

  const active = isActive(session)
  const currentId = session?.current?.id

  const sessionMode: SessionMode = mode === "cram" ? "cram" : "review"
  const aheadDays = aheadDaysOf(mode, scope)
  const sessionScope: SessionScope = scope === "all" ? "all" : "due"

  // `failed` is a deck whose session could not start, which a run leaves out instead of ending.
  const leave = useCallback(
    (failed = false) => {
      const controls = runRef.current
      if (controls) {
        if (failed) controls.onDeckFailed()
        else controls.onExit()
      } else if (exitRef.current) exitRef.current()
      else if (deckId) navigate("flashcard-deck", deckId, { replace: true })
      else navigate("flashcards", { replace: true })
    },
    [deckId],
  )

  // End on both unmount and shutdown: closing the native window does not unmount React.
  useEffect(() => {
    if (!deckId) {
      leave()
      return
    }
    const start = useSession.getState().start
    void start(deckId, sessionMode, sessionScope, aheadDays)
    const unregister = onShutdown(() => useSession.getState().end())
    return () => {
      unregister()
      void useSession.getState().end()
    }
  }, [deckId, sessionMode, sessionScope, aheadDays, leave])

  // A session the server has lost cannot be resumed, so the reader goes back to the deck, which
  // is also where the desktop lands when a session fails to start.
  useEffect(() => {
    if (status !== "gone" || useSession.getState().status !== "gone") return
    leave(true)
  }, [status, leave])

  // A card on screen holds the keys, so the panel takes focus when its session begins.
  const inPanel = embedded !== undefined
  useEffect(() => {
    if (inPanel) root.current?.focus()
  }, [inPanel])

  // Auto-reveal is a deck-preset setting, read once at start. Keyed on the card so an undo, which
  // brings a card back unrevealed, restarts the countdown the way a new card does.
  useEffect(() => {
    if (!currentId || revealed || !session) return
    const seconds = AUTO_REVEAL_SECONDS[session.autoReveal] ?? 0
    if (seconds <= 0) return
    const timer = window.setTimeout(() => useSession.getState().reveal(), seconds * 1000)
    return () => window.clearTimeout(timer)
  }, [currentId, revealed, session])

  // The card flips silently otherwise: nothing else on screen tells a screen reader
  // user the answer just appeared.
  useEffect(() => {
    if (revealed) announce(t("Flashcards", "StudyAnswerRevealedAnnouncement"))
  }, [revealed, announce, t])

  // Same for the queue moving on to the next card after a grade or an undo. Read
  // off the store directly rather than subscribing to `session`, which gets a new
  // reference on every field it holds, not only when the card changes.
  useEffect(() => {
    const current = useSession.getState().session
    if (!currentId || !current) return
    announce(
      t("Flashcards", "StudyCardProgressAnnouncementFormat", {
        0: current.progress.completed + 1,
        1: current.progress.total,
      }),
    )
  }, [currentId, announce, t])

  const betweenName = run?.between ? (run.between.model.finished?.deck.name ?? "") : null
  const nextName = run?.between?.model.next?.name
  useEffect(() => {
    if (betweenName === null) return
    const done = betweenName
      ? t("Flashcards", "BetweenDeckDoneFormat", { 0: betweenName })
      : t("Flashcards", "BetweenSetDone")
    announce(nextName ? `${done} ${t("Flashcards", "BetweenContinueWith", { 0: nextName })}` : done)
  }, [betweenName, nextName, announce, t])

  // The editor has no close event, so a target going back to null is the signal that an edit
  // finished and the card on screen may no longer say what it said.
  const editorWasOpen = useRef(false)
  useEffect(() => {
    const open = editorTarget !== null
    const justClosed = editorWasOpen.current && !open
    editorWasOpen.current = open
    if (!justClosed) return
    setEditCount((n) => n + 1)
    if (!currentId) return
    void fetchCard(currentId)
      .then((fresh) => useSession.getState().overlayCard(fresh))
      .catch((error: unknown) => {
        // A 404 means the edit trashed this card, which the server queue still holds until it is
        // dropped. Should the drop fail, a fresh session leaves it out instead.
        if (!(error instanceof ApiError) || error.status !== 404) return
        void useSession.getState().drop(currentId).then((dropped) => {
          if (!dropped && deckId) void useSession.getState().start(deckId, sessionMode, sessionScope, aheadDays)
        })
      })
  }, [editorTarget, currentId, deckId, sessionMode, sessionScope, aheadDays])

  const close = async () => {
    const state = useSession.getState()
    if (state.session?.current && state.session.graded > 0) {
      const ok = await dialog.confirm({
        title: t("Flashcards", "StudyLeaveTitle"),
        message: t("Flashcards", "StudyLeaveMessage"),
        confirmLabel: t("Flashcards", "StudyLeaveConfirm"),
        cancelLabel: t("Common", "Cancel"),
      })
      if (!ok) return
    }
    leave()
  }

  const editCurrent = () => {
    const id = useSession.getState().session?.current?.id
    if (deckId && id) openEdit(deckId, id)
  }

  const toggleFlag = () => {
    const shown = useSession.getState()
    const target = shownCard(shown)
    if (!deckId || !target) return
    const value = !target.isFlagged
    // Shown straight away: the session's copy of the card is frozen, so nothing will echo this
    // back and waiting for the write would leave the icon lying about its own click.
    shown.setFlagged(value)
    void flagCards.mutateAsync({ cardIds: [target.id], value }).catch(() => shown.setFlagged(!value))
  }

  const toggleMasks = () => {
    const target = shownCard(useSession.getState())
    if (!canShowMasks(target)) return
    setMasks((old) => ({ key: viewKey, on: old.key === viewKey ? !old.on : true }))
  }

  useSessionKeys({ root, inPanel, run, actionFor, actions: { close, editCurrent, toggleMasks } })

  // Fills the module canvas rather than taking over the whole window: an overlay pinned to the
  // window would sit its own bar on top of the OS titlebar's drag region, which swallows the
  // clicks meant for close and settings.
  return (
    <div ref={root} tabIndex={inPanel ? -1 : undefined} className="flex h-full min-h-0 flex-col bg-canvas outline-none">
      <StudyAnnouncer message={announcement} />
      <SessionTopbar
        session={session}
        active={active}
        compact={inPanel}
        onClose={() => void close()}
        tracker={run?.tracker}
        title={run?.between ? fc("StudyAll") : undefined}
        hideChip={run?.between != null}
      />

      {status === "loading" && (
        <div className="flex flex-1 items-center justify-center">
          <span className="text-ink-3">{t("Flashcards", "StudyLoading")}</span>
        </div>
      )}

      {active && card && session && (
        <StudyFrame
          occlusion={occlusion !== null}
          revealed={revealed}
          card={
            <CardSurface
              // Only an occlusion card holds view state (zoom, masks) that must start fresh each showing.
              key={occlusion ? (viewKey ?? undefined) : undefined}
              card={card}
              revealed={revealed}
              canUndo={session.canUndo && !busy}
              showMasks={showMasks}
              onToggleMasks={toggleMasks}
              onReveal={() => useSession.getState().reveal()}
              onEdit={editCurrent}
              onFlag={toggleFlag}
              onUndo={() => void useSession.getState().undo()}
            />
          }
          bar={[
            <RevealBar
              key="reveal"
              label={t("Flashcards", "StudyShowAnswerPrefix")}
              keyLabel={t("Flashcards", "StudyKeySpace")}
              onClick={() => useSession.getState().reveal()}
            />,
            <GradeRow
              key="grade"
              intervals={session.intervals}
              disabled={busy}
              onGrade={(grade) => void useSession.getState().grade(grade)}
            />,
          ]}
          hints={[<PreRevealHint key="pre" showMasks={canShowMasks(card)} />, <PostRevealHint key="post" />]}
        />
      )}

      {!active && run?.between && (
        <div className="flex min-h-0 flex-1 flex-col items-center px-6">
          <BetweenDecks {...run.between} />
          <BetweenFooter model={run.between.model} onContinue={run.onContinue} onBack={run.onExit} />
        </div>
      )}

      {session && !active && !run?.between && (
        <EndPanel
          caughtUp={isAllCaughtUp(session)}
          completed={session.progress.completed}
          onBackToDeck={() => leave()}
        />
      )}
    </div>
  )
}
