import { useEffect, useRef } from "react"

import { navigate } from "@/app/router"
import { onShutdown } from "@/app/shutdown"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { isEditableTarget } from "@/keybinds/chord"
import { useLocalActions } from "@/keybinds/local"
import { dialog } from "@/stores/dialog"

import { useFlagCards } from "../deck/api"
import { isModalOpen } from "@/lib/modal"

import { useCardEditor } from "../editor/store"
import { occlusionOf } from "../occlusion/card"
import { fetchCard } from "../session/api"
import { Hint, Kbd, UNDO_KEY_LABEL } from "../session/components/KeyHints"
import { StudyAnnouncer, useStudyAnnouncer } from "../study-announcer"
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

/**
 * The test screen. Everything it runs on is client-side - Test scores itself and writes no
 * schedule - so unlike the review screen there is no server session behind it, only a queue it
 * was handed and two records it leaves behind.
 */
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

  // The card flips, or the queue moves on to the next one, silently otherwise:
  // nothing else on screen tells a screen reader user either just happened. Reads
  // `t` directly rather than through `fc`, which is a new function every render.
  useEffect(() => {
    if (revealed) announce(t("Flashcards", "StudyAnswerRevealedAnnouncement"))
  }, [revealed, announce, t])

  useEffect(() => {
    if (!card) return
    announce(t("Flashcards", "StudyCardProgressAnnouncementFormat", { 0: index + 1, 1: queue.length }))
  }, [card, index, queue.length, announce, t])

  const backToDeck = () =>
    deckId ? navigate("flashcard-deck", deckId, { replace: true }) : navigate("flashcards", { replace: true })

  // Record unfinished test activity on both unmount and native window shutdown.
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

  // A queue that could not be fetched leaves nothing to run, so the reader goes back to the deck -
  // which is also where the desktop lands when a test fails to start.
  useEffect(() => {
    if (status !== "gone") return
    if (deckId) navigate("flashcard-deck", deckId, { replace: true })
    else navigate("flashcards", { replace: true })
  }, [status, deckId])

  // The editor has no close event, so a target going back to null is the signal that an edit
  // finished and the card on screen may no longer say what it said.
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
    // Only a test in progress is worth stopping for: abandoning it loses the score, where the
    // score screen has already recorded everything it was going to.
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
    // Shown straight away; the write is slower than the click and nothing echoes it back.
    state.setFlagged(value)
    void flagCards.mutateAsync({ cardIds: [target.id], value }).catch(() => state.setFlagged(!value))
  }

  // The listener wants whatever these are on the keypress, not on the render that bound it, so
  // they ride in a ref rather than making the window listener rebind on every render.
  const actions = useRef({ close, editCurrent })
  actions.current = { close, editCurrent }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return
      // A dialog is focus-trapped, but this listener is on the window and still fires - including
      // behind the app's own "leave test?" confirm, where Enter would grade the card it asks about.
      if (isModalOpen()) return

      const hit = actionFor(event)

      // Checked before the answer box, because Escape leaves the test from anywhere - including
      // mid-sentence - exactly as it does on the desktop.
      if (hit?.actionId === "flashcards-test.close") {
        event.preventDefault()
        void actions.current.close()
        return
      }

      // Everything else belongs to the box while it has focus: the typing, and its own undo.
      if (isEditableTarget(event.target)) return

      const state = useTest.getState()

      if (hit?.actionId === "flashcards-test.undo") {
        event.preventDefault()
        state.undo()
        return
      }

      // Before the answer is revealed nothing here is bound - the box owns the keyboard, and
      // grading a card the reader has not answered yet would be nonsense.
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

  const testCard = card && (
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
  )

  const controls = (
    <>
      {revealed ? (
        <TestGradeRow onGrade={(grade) => useTest.getState().grade(grade)} />
      ) : (
        <div className="flex items-center justify-center gap-2">
          <Button variant="outline" onClick={() => useTest.getState().reveal()}>
            {fc("TestReveal")}
          </Button>
          <Kbd>{fc("StudyKeyEnter")}</Kbd>
        </div>
      )}
      <div className="mt-3">
        <HintRow revealed={revealed} />
      </div>
    </>
  )

  // Fills the module canvas rather than taking over the whole window: an overlay pinned to the
  // window would sit its own bar on top of the OS titlebar's drag region, which swallows the
  // clicks meant for close and settings.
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
        // Card and grade row centre together so the row stays near a short prompt. An occlusion card
        // scrolls above a pinned grade row, so its image is sized to what the column leaves.
        occlusion ? (
          <div className="flex min-h-0 flex-1 flex-col items-center px-6">
            <div
              data-card-column
              className="scroll-thin flex min-h-0 w-full max-w-[780px] flex-1 flex-col overflow-y-auto pt-6 pb-3"
            >
              {testCard}
            </div>
            <div className="w-full max-w-[780px] shrink-0 pb-6">{controls}</div>
          </div>
        ) : (
          <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-6">
            <div className="m-auto w-full max-w-[780px] py-8">
              {testCard}
              <div className="mt-6">{controls}</div>
            </div>
          </div>
        )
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

/** The shortcut legend under the card. Test grades on 1-3 and takes Enter for "got it". */
function HintRow({ revealed }: { revealed: boolean }) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)

  return (
    <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5">
      {revealed ? (
        <>
          <Hint keys={fc("TestKeyGradeRange")}>{fc("StudyHintGrade")}</Hint>
          <Hint keys={fc("StudyKeyEnter")}>{fc("TestHintGotIt")}</Hint>
          <Hint keys="E">{fc("StudyHintEdit")}</Hint>
          <Hint keys={UNDO_KEY_LABEL}>{fc("StudyHintUndo")}</Hint>
        </>
      ) : (
        // The answer box has focus, so only Esc applies before the reveal.
        <Hint keys="Esc">{fc("StudyHintEnd")}</Hint>
      )}
    </div>
  )
}
