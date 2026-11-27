import { useEffect, useRef, type RefObject } from "react"

import type { ReviewGrade } from "@/api/types"
import { isEditableTarget } from "@/keybinds/chord"
import type { useLocalActions } from "@/keybinds/local"
import { isModalOpen } from "@/lib/modal"

import type { RunControls } from "./run"
import { useSession } from "./store"

const GRADE_ACTIONS: Record<string, ReviewGrade> = {
  "flashcards-session.grade-again": "again",
  "flashcards-session.grade-hard": "hard",
  "flashcards-session.grade-good": "good",
  "flashcards-session.grade-easy": "easy",
}

interface SessionKeyActions {
  close: () => Promise<void>
  editCurrent: () => void
  toggleMasks: () => void
}

/**
 * The review screen's keyboard. On the page it listens on the window, and in a panel only while
 * focus is inside `root`, so typing elsewhere never grades a card.
 */
export function useSessionKeys({
  root,
  inPanel,
  run,
  actionFor,
  actions,
}: {
  root: RefObject<HTMLElement | null>
  inPanel: boolean
  run: RunControls | undefined
  actionFor: ReturnType<typeof useLocalActions>
  actions: SessionKeyActions
}) {
  // The listener wants whatever these are on the keypress, not on the render that bound it, so
  // they ride in refs rather than making the listener rebind on every render.
  const runRef = useRef(run)
  runRef.current = run
  const actionsRef = useRef(actions)
  actionsRef.current = actions

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return
      // A dialog is focus-trapped, but this listener is on the window and still fires, including
      // behind the app's own "leave session?" confirm, where Space would grade the card it asks about.
      if (isModalOpen()) return
      if (isEditableTarget(event.target)) return

      const hit = actionFor(event)
      const between = runRef.current?.between ?? null

      // S and Enter belong to the screen between decks and are not remappable actions.
      if (between && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key.toLowerCase() === "s" && between.model.next) {
          event.preventDefault()
          runRef.current?.onSkip()
          return
        }
        if (event.key === "Enter" && !between.model.next) {
          event.preventDefault()
          runRef.current?.onExit()
          return
        }
      }
      if (!hit) return

      const state = useSession.getState()

      // Works on the completion screen too: undo there pulls the last card back rather than
      // being a no-op.
      if (hit.actionId === "flashcards-session.undo") {
        event.preventDefault()
        if (!between) void state.undo()
        return
      }

      if (hit.actionId === "flashcards-session.close") {
        event.preventDefault()
        void actionsRef.current.close()
        return
      }

      if (hit.actionId === "flashcards-session.reveal") {
        event.preventDefault()
        if (between) {
          if (between.model.next) runRef.current?.onContinue()
          return
        }
        if (state.session?.current && !state.revealed) state.reveal()
        else void state.grade("good")
        return
      }

      if (hit.actionId === "flashcards-session.edit") {
        event.preventDefault()
        actionsRef.current.editCurrent()
        return
      }

      if (hit.actionId === "flashcards-session.show-masks") {
        event.preventDefault()
        actionsRef.current.toggleMasks()
        return
      }

      const grade = GRADE_ACTIONS[hit.actionId]
      if (grade) {
        event.preventDefault()
        void state.grade(grade)
      }
    }

    const target: HTMLElement | Window | null = inPanel ? root.current : window
    if (!target) return
    target.addEventListener("keydown", onKeyDown as EventListener)
    return () => target.removeEventListener("keydown", onKeyDown as EventListener)
  }, [actionFor, inPanel, root])
}
