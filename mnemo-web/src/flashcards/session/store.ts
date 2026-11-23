import { create } from "zustand"

import { ApiError } from "@/api/client"
import { describeError } from "@/api/error-copy"
import type { CardDto, ReviewGrade, SessionMode, SessionScope, StudySessionDto } from "@/api/types"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { toast } from "@/stores/toast"

import { dropCard, endSession, gradeCard, startSession, undoGrade } from "./api"

/**
 * Drives one live study session. The server owns the queue and answers every call with the whole
 * session, so this holds that payload plus the handful of things the server has no opinion on:
 * whether the answer is showing, and the local overlays described below.
 */
export interface SessionState {
  status: "idle" | "loading" | "ready" | "gone"
  session: StudySessionDto | null
  /** True once the answer half is showing. Reset by every card change. */
  revealed: boolean
  /**
   * Cards as edited or flagged since the session started, by id. `session.current` is the
   * snapshot the queue captured at start and never changes under us, so an edit or a flag has to
   * be layered on here, and it has to stay for the life of the session: a card comes round again
   * on a learning step or on an undo, and the server hands back the same snapshot each time.
   */
  overlays: Record<string, CardDto>
  /** True while a grade or undo is in flight, so a second one cannot start on top of it. */
  busy: boolean
  /** Every grade that still stands, oldest first, kept for the between decks screens. */
  log: GradeLogEntry[]
  /** Time spent on cards, each capped so a break does not count as study. */
  activeMs: number
  /** When the clock last moved, or null before the first card shows. */
  mark: number | null
  /** The session id `release` has already ended on the Host. */
  releasedId: string | null
  start: (deckId: string, mode: SessionMode, scope: SessionScope, aheadDays?: number | null) => Promise<void>
  reveal: () => void
  grade: (grade: ReviewGrade) => Promise<void>
  undo: () => Promise<void>
  /** Takes a card an edit removed out of the queue, so the session carries on where it was. False when that failed. */
  drop: (cardId: string) => Promise<boolean>
  end: () => Promise<void>
  /** Ends the Host session but keeps the finished one on screen, so time after it is not study. */
  release: () => Promise<void>
  overlayCard: (card: CardDto) => void
  setFlagged: (flagged: boolean) => void
}

export interface GradeLogEntry {
  cardId: string
  grade: ReviewGrade
}

const MAX_CARD_MS = 60_000

/**
 * Bumped by every start and end. StrictMode mounts effects twice, so two starts race on mount and
 * the second supersedes the first server-side. A start that no longer matches ends its own session.
 */
let generation = 0

/**
 * The start request still in flight; a start sends nothing until it settles. The host supersedes a
 * deck's live session on every start and may handle two concurrent requests in either order.
 */
let startInFlight: Promise<void> = Promise.resolve()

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
        // The desktop bounces to the deck when a session cannot be started, with no error surface.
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
      // The card id is what stops a double-tap from grading the next, unseen card. A 409 comes
      // back as the session's real state, so it lands here like any other answer.
      const next = await gradeCard(session.sessionId, { cardId: current.id, grade })
      const now = Date.now()
      const since = state.mark === null ? 0 : Math.min(now - state.mark, MAX_CARD_MS)
      set({
        session: next,
        busy: false,
        revealed: false,
        log: [...state.log, { cardId: current.id, grade }],
        activeMs: state.activeMs + since,
        mark: now,
      })
    } catch (error) {
      // The card stays revealed. The server commits a grade before it answers, so a failed
      // request can mean the grade landed anyway; un-revealing the card would tell the reader
      // nothing happened when it might have, and could let them grade it a second time.
      set({ busy: false })
      failed(error, "StudyGradeErrorTitle", () => void get().grade(grade), set)
    }
  },

  undo: async () => {
    const { session, busy } = get()
    if (!session?.canUndo || busy) return

    set({ busy: true })
    try {
      const next = await undoGrade(session.sessionId)
      set({ session: next, busy: false, revealed: false, log: get().log.slice(0, -1), mark: Date.now() })
    } catch (error) {
      set({ busy: false })
      failed(error, "StudyUndoErrorTitle", () => void get().undo(), set)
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

/**
 * The card the screen shows: the reader's own copy of the current card when they have edited or
 * flagged it during this session, otherwise the snapshot the server sent.
 */
export function shownCard(state: Pick<SessionState, "overlays" | "session">): CardDto | null {
  const current = state.session?.current
  if (!current) return null
  return state.overlays[current.id] ?? current
}

/**
 * A session the server no longer has - swept after an idle hour, or lost to a host restart -
 * cannot be resumed, so the screen gives up and the page sends the reader back to the deck.
 *
 * Anything else surfaces as a toast with a retry. Retrying the same grade or undo is always
 * safe even if the first attempt actually committed: gradeCard treats a stale-card 409 as the
 * session's real state rather than an error, so a repeat lands on the current card either way.
 */
function failed(
  error: unknown,
  titleKey: string,
  retry: () => void,
  set: (partial: Partial<SessionState>) => void,
) {
  if (error instanceof ApiError && error.status === 404) {
    set({ status: "gone", session: null })
    return
  }
  const t = createTranslate(useI18nStore.getState().bundle)
  toast.warning(t("Flashcards", titleKey), {
    description: describeError(t, error),
    primary: { label: t("Flashcards", "Retry"), onClick: retry },
  })
}
