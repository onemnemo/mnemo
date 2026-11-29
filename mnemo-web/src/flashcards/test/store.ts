import { create } from "zustand"

import type { CardDto, TestResultDto } from "@/api/types"

import { fetchTestQueue, fetchTestRetakeQueue, recordActivity, recordAttempt } from "./api"
import { applyTally, EMPTY_TALLY, type TestGrade, type TestTally, tested } from "./test"

interface TestState {
  status: "idle" | "loading" | "empty" | "active" | "complete" | "gone"
  deckId: string
  deckName: string
  /** Stamped by the server and sent back with both writes. */
  startedAt: string
  queue: CardDto[]
  index: number
  answers: string[]
  grades: (TestGrade | null)[]
  tally: TestTally
  revealed: boolean
  /** Null until the write returns. The score paints first. */
  result: TestResultDto | null
  resultFailed: boolean
  start: (deckId: string) => Promise<void>
  setAnswer: (text: string) => void
  reveal: () => void
  grade: (grade: TestGrade) => void
  undo: () => void
  replaceCurrent: (card: CardDto) => void
  setFlagged: (flagged: boolean) => void
  retakeMissed: (cardIds: string[]) => Promise<void>
  leave: () => Promise<void>
}

/** StrictMode mounts twice. Two queue reads race and the older is dropped. */
let generation = 0

/** Guards the two one-way writes against firing twice for one test. */
let attemptRecorded = false
let activityRecorded = false

const IDLE = {
  deckId: "",
  deckName: "",
  startedAt: "",
  queue: [],
  index: 0,
  answers: [],
  grades: [],
  tally: EMPTY_TALLY,
  revealed: false,
  result: null,
  resultFailed: false,
}

export const useTest = create<TestState>((set, get) => ({
  status: "idle",
  ...IDLE,

  start: async (deckId) => {
    const mine = ++generation
    attemptRecorded = false
    activityRecorded = false
    set({ status: "loading", ...IDLE })

    try {
      const queue = await fetchTestQueue(deckId)
      if (mine !== generation) return
      set({
        status: queue.cards.length === 0 ? "empty" : "active",
        deckId,
        deckName: queue.deckName,
        startedAt: queue.startedAt,
        queue: queue.cards,
        index: 0,
        answers: queue.cards.map(() => ""),
        grades: queue.cards.map(() => null),
        tally: EMPTY_TALLY,
        revealed: false,
        result: null,
        resultFailed: false,
      })
    } catch {
      if (mine !== generation) return
      // The page navigates back to the deck. No error is shown.
      set({ status: "gone" })
    }
  },

  setAnswer: (text) => {
    const { index, answers, status } = get()
    if (status !== "active") return
    const next = [...answers]
    next[index] = text
    set({ answers: next })
  },

  reveal: () => {
    if (get().status !== "active" || get().revealed) return
    set({ revealed: true })
  },

  grade: (grade) => {
    const { status, revealed, index, grades, tally, queue } = get()
    if (status !== "active" || !revealed) return

    const nextGrades = [...grades]
    nextGrades[index] = grade
    const nextTally = applyTally(tally, grade, +1)
    const nextIndex = index + 1

    set({ grades: nextGrades, tally: nextTally, index: nextIndex, revealed: false })

    if (nextIndex >= queue.length) void complete(set, get)
  },

  undo: () => {
    const { status, index, grades, tally } = get()
    if (status !== "active" || index <= 0) return

    const previous = index - 1
    const graded = grades[previous]
    const nextGrades = [...grades]
    nextGrades[previous] = null

    set({
      index: previous,
      grades: nextGrades,
      tally: graded ? applyTally(tally, graded, -1) : tally,
      revealed: false,
    })
  },

  replaceCurrent: (card) => {
    const { queue, index } = get()
    if (index >= queue.length) return
    set({ queue: queue.map((c, i) => (i === index ? card : c)) })
  },

  setFlagged: (flagged) => {
    const { queue, index } = get()
    const current = queue[index]
    if (!current) return
    set({ queue: queue.map((c, i) => (i === index ? { ...c, isFlagged: flagged } : c)) })
  },

  /** Records the effort first. The score screen never unmounts, so leave never runs. */
  retakeMissed: async (cardIds) => {
    const { deckId, startedAt, tally } = get()
    if (!deckId || cardIds.length === 0) return

    const finishedCards = tested(tally)
    if (!activityRecorded && finishedCards > 0) {
      activityRecorded = true
      await recordActivity(deckId, { startedAt, cardsTested: finishedCards }).catch(() => undefined)
    }

    const mine = ++generation
    attemptRecorded = false
    activityRecorded = false
    set({ status: "loading", ...IDLE })

    try {
      const queue = await fetchTestRetakeQueue(deckId, cardIds)
      if (mine !== generation) return
      set({
        status: queue.cards.length === 0 ? "empty" : "active",
        deckId,
        deckName: queue.deckName,
        startedAt: queue.startedAt,
        queue: queue.cards,
        index: 0,
        answers: queue.cards.map(() => ""),
        grades: queue.cards.map(() => null),
        tally: EMPTY_TALLY,
        revealed: false,
        result: null,
        resultFailed: false,
      })
    } catch {
      if (mine !== generation) return
      set({ status: "gone" })
    }
  },

  /** A closed browser tab gets no other chance to write the effort. */
  leave: async () => {
    const { deckId, startedAt, tally } = get()
    const cards = tested(tally)
    generation++
    set({ status: "idle", ...IDLE })

    if (activityRecorded || cards <= 0 || !deckId) return
    activityRecorded = true
    await recordActivity(deckId, { startedAt, cardsTested: cards }).catch(() => undefined)
  },
}))

async function complete(
  set: (partial: Partial<TestState>) => void,
  get: () => TestState,
): Promise<void> {
  const { deckId, startedAt, tally } = get()
  set({ status: "complete", revealed: false })

  if (attemptRecorded || tested(tally) <= 0) return
  attemptRecorded = true

  const mine = generation
  try {
    const result = await recordAttempt(deckId, {
      startedAt,
      gotIt: tally.gotIt,
      close: tally.close,
      missed: tally.missed,
    })
    if (mine === generation) set({ result })
  } catch {
    // The score uses the tally. The delta and best and trend are lost.
    if (mine === generation) set({ resultFailed: true })
  }
}
