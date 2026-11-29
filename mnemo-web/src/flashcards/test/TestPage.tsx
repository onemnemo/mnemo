import { useEffect, useRef } from "react"

import { navigate } from "@/app/router"
import { onShutdown } from "@/app/shutdown"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { useFlagCards } from "@/flashcards/deck/api"
import { useCardEditor } from "@/flashcards/editor/store"
import { occlusionOf } from "@/flashcards/occlusion/card"
import { fetchCard } from "@/flashcards/session/api"
import { ActionHint, Hint, HintLine } from "@/flashcards/session/components/KeyHints"
import { RevealBar } from "@/flashcards/session/components/RevealBar"
import { StudyFrame } from "@/flashcards/session/components/StudyFrame"
import { StudyAnnouncer, useStudyAnnouncer } from "@/flashcards/study-announcer"
import { useT } from "@/i18n/useT"
import { isEditableTarget } from "@/keybinds/chord"
import { useLocalActions } from "@/keybinds/local"
import { isModalOpen } from "@/lib/modal"
import { dialog } from "@/stores/dialog"

import { ScorePanel } from "./components/ScorePanel"
import { TestCard } from "./components/TestCard"
import { TestGradeRow } from "./components/TestGradeRow"
import { TestTopbar } from "./components/TestTopbar"
import { useTest } from "./store"
import { type TestGrade, tested } from "./test"

const GRADE_ACTIONS: Record<string, TestGrade> = {
  "flashcards-test.grade-missed": "missed",
  "flashcards-test.grade-close": "close",
  "flashcards-test.grade-got-it": "gotIt",
}

export function TestPage({ deckId }: { deckId?: string }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  const status = useTest((s) => s.status)
  const deckName = useTest((s) => s.deckName)
  const queue = useTest((s) => s.queue)
  const index = useTest((s) => s.index)
  const answers = useTest((s) => s.answers)
  const grades = useTest((s) => s.grades)
  const tally = useTest((s) => s.tally)
  const revealed = useTest((s) => s.revealed)
  const result = useTest((s) => s.result)
  const resultFailed = useTest((s) => s.resultFailed)

  const editorTarget = useCardEditor((s) => s.target)
  const openEdit = useCardEditor((s) => s.openEdit)
  const flagCards = useFlagCards(deckId ?? "")
  const actionFor = useLocalActions("flashcards-test")
  const { message: announcement, announce } = useStudyAnnouncer()

  const card = queue[index] ?? null
  const active = status === "active" && card !== null

  // Reads t directly since fc changes on every render.
  useEffect(() => {
    if (revealed) announce(t("Flashcards", "StudyAnswerRevealedAnnouncement"))
  }, [revealed, announce, t])

  useEffect(() => {
    if (!card) return
    announce(t("Flashcards", "StudyCardProgressAnnouncementFormat", { 0: index + 1, 1: queue.length }))
  }, [card, index, queue.length, announce, t])

  const backToDeck = () =>
    deckId ? navigate("flashcard-deck", deckId, { replace: true }) : navigate("flashcards", { replace: true })

  useEffect(() => {
    if (!deckId) {
      navigate("flashcards", { replace: true })
      return
    }
    void useTest.getState().start(deckId)
    const unregister = onShutdown(() => useTest.getState().leave())
    return () => {
      unregister()
      void useTest.getState().leave()
    }
  }, [deckId])

  useEffect(() => {
    if (status !== "gone") return
    if (deckId) navigate("flashcard-deck", deckId, { replace: true })
    else navigate("flashcards", { replace: true })
  }, [status, deckId])

  // The editor has no close event. A null target means an edit finished.
  const editorWasOpen = useRef(false)
  useEffect(() => {
    const open = editorTarget !== null
    const justClosed = editorWasOpen.current && !open
    editorWasOpen.current = open
    if (!justClosed || !card) return
    void fetchCard(card.id)
      .then((fresh) => useTest.getState().replaceCurrent(fresh))
      .catch(() => undefined)
  }, [editorTarget, card])

  const close = async () => {
    const state = useTest.getState()
    // The score screen already recorded everything. Only a test in progress asks.
    if (state.status === "active" && tested(state.tally) > 0) {
      const ok = await dialog.confirm({
        title: fc("TestLeaveTitle"),
        message: fc("TestLeaveMessage"),
        confirmLabel: fc("StudyLeaveConfirm"),
        cancelLabel: t("Common", "Cancel"),
      })
      if (!ok) return
    }
    backToDeck()
  }

  const editCurrent = () => {
    const state = useTest.getState()
    const id = state.queue[state.index]?.id
    if (deckId && id) openEdit(deckId, id)
  }

  const toggleFlag = () => {
    const state = useTest.getState()
    const target = state.queue[state.index]
    if (!deckId || !target) return
    const value = !target.isFlagged
    // Shown at once since nothing echoes the write back.
    state.setFlagged(value)
    void flagCards.mutateAsync({ cardIds: [target.id], value }).catch(() => state.setFlagged(!value))
  }

  // A ref lets the listener read the latest actions without rebinding.
  const actions = useRef({ close, editCurrent })
  actions.current = { close, editCurrent }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return
      // The window listener fires behind an open dialog.
      if (isModalOpen()) return

      const hit = actionFor(event)

      // Checked before the answer box so Escape leaves the test even mid-sentence.
      if (hit?.actionId === "flashcards-test.close") {
        event.preventDefault()
        void actions.current.close()
        return
      }

      // Other keys belong to the answer box while it has focus.
      if (isEditableTarget(event.target)) return

      const state = useTest.getState()

      if (hit?.actionId === "flashcards-test.undo") {
        event.preventDefault()
        state.undo()
        return
      }

      // Grading and editing wait for the reveal.
      if (!hit || !state.revealed) return

      if (hit.actionId === "flashcards-test.edit") {
        event.preventDefault()
        actions.current.editCurrent()
        return
      }

      const grade = GRADE_ACTIONS[hit.actionId]
      if (grade) {
        event.preventDefault()
        state.grade(grade)
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [actionFor])

  const missed = queue.filter((_, i) => grades[i] === "missed")
  const occlusion = card !== null && occlusionOf(card) !== null

  // Fills the module canvas. A full window overlay would block the titlebar drag region.
  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      <StudyAnnouncer message={announcement} />
      <TestTopbar
        deckId={deckId}
        deckName={deckName}
        tally={tally}
        completed={index}
        total={queue.length}
        active={active}
        onClose={() => void close()}
      />

      {status === "loading" && (
        <div className="flex flex-1 items-center justify-center">
          <span className="text-ink-3">{fc("StudyLoading")}</span>
        </div>
      )}

      {status === "empty" && (
        <div className="m-auto flex max-w-[420px] flex-col items-center gap-4 px-6 text-center">
          <AppIcon name="common/file-text" size={48} className="text-ink-3" />
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink">{fc("TestEmptyTitle")}</h2>
          <p className="text-[13.5px] text-ink-2">{fc("TestEmptyDesc")}</p>
          <Button onClick={backToDeck}>{fc("BackToDeck")}</Button>
        </div>
      )}

      {active && card && (
        <StudyFrame
          occlusion={occlusion}
          revealed={revealed}
          card={
            <TestCard
              card={card}
              answer={answers[index] ?? ""}
              revealed={revealed}
              canUndo={index > 0}
              onAnswerChange={(text) => useTest.getState().setAnswer(text)}
              onReveal={() => useTest.getState().reveal()}
              onEdit={editCurrent}
              onFlag={toggleFlag}
              onUndo={() => useTest.getState().undo()}
            />
          }
          bar={[
            <RevealBar
              key="reveal"
              label={fc("TestReveal")}
              keyLabel={fc("StudyKeyEnter")}
              onClick={() => useTest.getState().reveal()}
            />,
            <TestGradeRow key="grade" onGrade={(grade) => useTest.getState().grade(grade)} />,
          ]}
          hints={[<HintRow key="pre" revealed={false} />, <HintRow key="post" revealed />]}
        />
      )}

      {status === "complete" && (
        <ScorePanel
          deckName={deckName}
          tally={tally}
          result={result}
          failed={resultFailed}
          missed={missed}
          onRetake={() => void useTest.getState().retakeMissed(missed.map((card) => card.id))}
          onBackToDeck={backToDeck}
        />
      )}
    </div>
  )
}

function HintRow({ revealed }: { revealed: boolean }) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)

  return (
    <HintLine>
      {revealed ? (
        <>
          <Hint keys={fc("TestKeyGradeRange")}>{fc("StudyHintGrade")}</Hint>
          <Hint keys={fc("StudyKeyEnter")}>{fc("TestHintGotIt")}</Hint>
          <ActionHint action="flashcards-test.edit">{fc("StudyHintEdit")}</ActionHint>
          <ActionHint action="flashcards-test.undo">{fc("StudyHintUndo")}</ActionHint>
        </>
      ) : (
        // Only the close key applies before the reveal since the answer box has focus.
        <ActionHint action="flashcards-test.close">{fc("StudyHintEnd")}</ActionHint>
      )}
    </HintLine>
  )
}
