import { create } from "zustand"

import { isMissing } from "@/api/client"
import { describeError } from "@/api/error-copy"
import type { CardDto, ReviewGrade, SessionMode, SessionScope, StudySessionDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { toast } from "@/stores/toast"

import { dropCard, endSession, gradeCard, startSession, undoGrade } from "./api"

export interface SessionState {
  status: "idle" | "loading" | "ready" | "gone"
  session: StudySessionDto | null
  revealed: boolean
  /** Edits are layered over the session.current snapshot from start. */
  overlays: Record<string, CardDto>
  busy: boolean
  log: GradeLogEntry[]
  /** Each card is capped so a break does not count as study. */
  activeMs: number
  mark: number | null
  releasedId: string | null
  start: (deckId: string, mode: SessionMode, scope: SessionScope, aheadDays?: number | null) => Promise<void>
  reveal: () => void
  grade: (grade: ReviewGrade) => Promise<void>
  undo: () => Promise<void>
  drop: (cardId: string) => Promise<boolean>
  end: () => Promise<void>
  /** Holds the finished session on screen. Time after it is not study. */
  release: () => Promise<void>
  overlayCard: (card: CardDto) => void
  setFlagged: (flagged: boolean) => void
}

export interface GradeLogEntry {
  cardId: string
  grade: ReviewGrade
  /** The undo was refused. The review still counts and a later undo moves on to the one before it. */
  kept?: boolean
}

const MAX_CARD_MS = 60_000

/** StrictMode mounts twice. A second start supersedes the first. */
let generation = 0

/** The host may answer concurrent starts out of order. A new start waits for this one. */
let startInFlight: Promise<void> = Promise.resolve()

let lastStart: Parameters<SessionState["start"]> | null = null

export const useSession = create<SessionState>((set, get) => ({
  status: "idle",
  session: null,
  revealed: false,
  overlays: {},
  busy: false,
  log: [],
  activeMs: 0,
  mark: null,
  releasedId: null,

  start: (deckId, mode, scope, aheadDays = null) => {
    const mine = ++generation
    lastStart = [deckId, mode, scope, aheadDays]
    set({ status: "loading", session: null, busy: false, revealed: false, overlays: {}, log: [], activeMs: 0, mark: null, releasedId: null })
    const run = startInFlight.then(async () => {
      // Checked after the wait so a start cancelled in the same tick never reaches the host.
      if (mine !== generation) return
      try {
        const session = await startSession({ deckId, mode, scope, ...(aheadDays ? { aheadDays } : {}) })
        if (mine !== generation) {
          void endSession(session.sessionId)
          return
        }
        set({ status: "ready", session, revealed: false, mark: Date.now() })
      } catch {
        if (mine !== generation) return
        // The page navigates back to the deck. No error is shown.
        set({ status: "gone", session: null })
      }
    })
    startInFlight = run
    return run
  },

  reveal: () => {
    if (get().session?.current == null || get().revealed) return
    set({ revealed: true })
  },

  grade: async (grade) => {
    const state = get()
    const { session, revealed, busy } = state
    const current = shownCard(state)
    if (!session || !current || !revealed || busy) return

    set({ busy: true })
    try {
      const next = await gradeCard(session.sessionId, { cardId: current.id, grade, revision: session.revision })
      if (get().session?.sessionId !== session.sessionId) return
      const now = Date.now()
      const since = state.mark === null ? 0 : Math.min(now - state.mark, MAX_CARD_MS)
      set({
        session: next,
        busy: false,
        revealed: false,
        // A card that is gone by now is not graded and has no review to undo.
        log: next.graded > session.graded ? [...state.log, { cardId: current.id, grade: next.lastGrade ?? grade }] : state.log,
        activeMs: state.activeMs + since,
        mark: now,
      })
    } catch (error) {
      // The server may save the grade before an error. The card stays revealed.
      if (get().session?.sessionId !== session.sessionId) return
      set({ busy: false })
      if (isMissing(error)) await restart(session.sessionId, "StudyRestartedGradeMessage")
      else failed(session, error, "StudyGradeErrorTitle", () => void get().grade(grade))
    }
  },

  undo: async () => {
    const { session, busy } = get()
    if (!session?.canUndo || busy) return

    set({ busy: true })
    try {
      const next = await undoGrade(session.sessionId, session.revision)
      if (get().session?.sessionId !== session.sessionId) return
      const { log } = get()
      const at = log.findLastIndex((entry) => !entry.kept)
      if (next.graded >= session.graded) {
        set({ session: next, busy: false, log: log.map((entry, i) => (i === at ? { ...entry, kept: true } : entry)) })
        const t = createTranslate(useI18nStore.getState().bundle)
        toast.warning(t("Flashcards", "StudyUndoErrorTitle"), { description: t("Flashcards", "StudyUndoRefusedMessage") })
        return
      }
      set({ session: next, busy: false, revealed: false, log: log.filter((_, i) => i !== at), mark: Date.now() })
    } catch (error) {
      if (get().session?.sessionId !== session.sessionId) return
      set({ busy: false })
      if (isMissing(error)) await restart(session.sessionId, "StudyRestartedUndoMessage")
      else failed(session, error, "StudyUndoErrorTitle", () => void get().undo())
    }
  },

  drop: async (cardId) => {
    const { session } = get()
    if (!session) return false
    try {
      const next = await dropCard(session.sessionId, cardId)
      if (get().session?.sessionId === next.sessionId) set({ session: next, revealed: false })
      return true
    } catch {
      return false
    }
  },

  end: async () => {
    const { session, releasedId } = get()
    generation++
    set({ status: "idle", session: null, busy: false, revealed: false, overlays: {}, log: [], activeMs: 0, mark: null, releasedId: null })
    if (session && releasedId !== session.sessionId) await endSession(session.sessionId).catch(() => undefined)
  },

  release: async () => {
    const { session, releasedId } = get()
    if (!session || releasedId === session.sessionId) return
    set({ releasedId: session.sessionId })
    await endSession(session.sessionId).catch(() => undefined)
  },

  overlayCard: (card) => set({ overlays: { ...get().overlays, [card.id]: card } }),

  setFlagged: (flagged) => {
    const current = shownCard(get())
    if (!current) return
    set({ overlays: { ...get().overlays, [current.id]: { ...current, isFlagged: flagged } } })
  },
}))

export function shownCard(state: Pick<SessionState, "overlays" | "session">): CardDto | null {
  const current = state.session?.current
  if (!current) return null
  return state.overlays[current.id] ?? current
}

/** The host drops a session left idle for an hour. A fresh one is started in its place and the reader is told. */
async function restart(lost: string, messageKey: string): Promise<void> {
  const { session, log, activeMs, start } = useSession.getState()
  if (session?.sessionId !== lost || !lastStart) return

  const run = start(...lastStart)
  const mine = generation
  // What was already studied still belongs to this sitting.
  useSession.setState({ log, activeMs })
  await run
  if (mine !== generation) return

  const t = createTranslate(useI18nStore.getState().bundle)
  if (useSession.getState().status === "ready") {
    toast.info(t("Flashcards", "StudySessionRestartedTitle"), { description: t("Flashcards", messageKey) })
  } else {
    toast.warning(t("Flashcards", "StudySessionEndedTitle"), { description: t("Flashcards", "StudySessionEndedMessage") })
  }
}

/** A toast can outlive the turn or even the session it belongs to. */
function failed(session: StudySessionDto, error: unknown, titleKey: string, retry: () => void) {
  const t = createTranslate(useI18nStore.getState().bundle)
  toast.warning(t("Flashcards", titleKey), {
    description: describeError(t, error),
    primary: {
      label: t("Flashcards", "Retry"),
      onClick: () => {
        if (useSession.getState().session === session) retry()
      },
    },
  })
}
