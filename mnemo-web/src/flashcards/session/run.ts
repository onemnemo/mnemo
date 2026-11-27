import type { DeckSummaryDto, ReviewGrade, StudySessionDto } from "@/api/types"

import { estimatedMinutes, sortDecks } from "@/flashcards/library/tree"

import type { GradeLogEntry } from "./store"
import { STUDY_ALL } from "./study-all"

export type GradeTally = Record<ReviewGrade, number>

export interface RunDeck {
  id: string
  name: string
  icon: string | null
  folderId: string | null
  /** Cards the library counted as due when the run began. */
  due: number
  lastStudied: string | null
}

export interface DeckResult {
  deck: RunDeck
  /** Cards the reader saw at least once. */
  cards: number
  /** Cards that left the queue, which is what the tracker counts. */
  completed: number
  /** Cards the session had in its queue. */
  planned: number
  seconds: number
  /** Cards whose first answer was not Again. */
  firstTry: number
  grades: GradeTally
}

export interface Totals {
  cards: number
  seconds: number
  firstTry: number
  grades: GradeTally
}

export interface RunProgress {
  order: readonly RunDeck[]
  /** The deck being studied, as an index into `order`. */
  current: number
  skipped: ReadonlySet<string>
  /** Decks already finished and handed on, oldest first. */
  results: readonly DeckResult[]
}

export interface BetweenProps {
  model: BetweenModel
  /** Cards due tomorrow, or null while that is still unknown. */
  tomorrow: number | null
}

/** What a Study all run hands the page: the tracker over the whole set and, between two decks, what to show. */
export interface RunControls {
  tracker: { done: number; total: number }
  /** Set while the deck just finished is on screen and the run is waiting on the reader. */
  between: BetweenProps | null
  onContinue: () => void
  onSkip: () => void
  onExit: () => void
  /** A deck whose session could not start is left out rather than ending the run. */
  onDeckFailed: () => void
}

export type BarState = "done" | "next" | "pending" | "skipped"

export interface SetBar {
  deck: RunDeck
  state: BarState
  /** Cards the bar's height stands for. */
  weight: number
}

export interface BetweenModel {
  /** True when no deck is left to study. */
  last: boolean
  finished: DeckResult | null
  next: RunDeck | null
  /** Every finished deck, the one just done included. */
  results: readonly DeckResult[]
  /** Decks still to study, the next one first. */
  pending: readonly RunDeck[]
  deckCount: number
  /** One entry per deck in the set, skipped ones included, in run order. */
  bars: readonly SetBar[]
  cardsLeft: number
  minutesLeft: number
  totals: Totals
  secondsPerCard: number
}

const EMPTY_TALLY: GradeTally = { again: 0, hard: 0, good: 0, easy: 0 }

/** Decks with work today, in the order the library sorts them by due. */
export function runSet(decks: readonly DeckSummaryDto[]): RunDeck[] {
  const waiting = decks.filter((deck) => deck.dueCounts.total > 0)
  return sortDecks(waiting, "due").map((deck) => ({
    id: deck.id,
    name: deck.name,
    icon: deck.icon,
    folderId: deck.folderId,
    due: deck.dueCounts.total,
    lastStudied: deck.lastStudied,
  }))
}

/**
 * The route that studies everything due today: one deck when only one has work, the run over every
 * deck otherwise, and null when nothing is due.
 */
export function studyDueRoute(decks: readonly DeckSummaryDto[]): [string, string, string] | null {
  const set = runSet(decks)
  if (set.length === 0) return null
  return [set.length === 1 ? set[0].id : STUDY_ALL, "review", "due"]
}

/** The route behind a Study button: what is due, else a full review of the deck with the most work. Null with no decks. */
export function studyNowRoute(decks: readonly DeckSummaryDto[]): [string, string, string] | null {
  const due = studyDueRoute(decks)
  if (due) return due
  const top = sortDecks([...decks], "due")[0]
  return top ? [top.id, "review", "all"] : null
}

export function startRun(order: readonly RunDeck[]): RunProgress {
  return { order, current: 0, skipped: new Set(), results: [] }
}

/** The decks after the current one that are still to be studied. */
export function remaining(run: RunProgress): RunDeck[] {
  return run.order.slice(run.current + 1).filter((deck) => !run.skipped.has(deck.id))
}

/** Hands the finished deck on, when it had anything, and moves to the next deck that is left. */
export function advance(run: RunProgress, result: DeckResult | null): RunProgress {
  const next = remaining(run)[0]
  return {
    ...run,
    results: result ? [...run.results, result] : run.results,
    current: next ? run.order.indexOf(next) : run.order.length,
  }
}

/** Leaves the next deck out of the run. */
export function skipNext(run: RunProgress): RunProgress {
  const next = remaining(run)[0]
  if (!next) return run
  return { ...run, skipped: new Set([...run.skipped, next.id]) }
}

export function tallyLog(log: readonly GradeLogEntry[]): { cards: number; firstTry: number; grades: GradeTally } {
  const first = new Map<string, ReviewGrade>()
  const grades: GradeTally = { ...EMPTY_TALLY }
  for (const entry of log) {
    grades[entry.grade] += 1
    if (!first.has(entry.cardId)) first.set(entry.cardId, entry.grade)
  }
  let firstTry = 0
  for (const grade of first.values()) if (grade !== "again") firstTry += 1
  return { cards: first.size, firstTry, grades }
}

export function resultOf(
  deck: RunDeck,
  session: Pick<StudySessionDto, "progress">,
  log: readonly GradeLogEntry[],
  activeMs: number,
): DeckResult {
  return {
    deck,
    ...tallyLog(log),
    completed: session.progress.completed,
    planned: session.progress.total,
    seconds: Math.round(activeMs / 1000),
  }
}

/** The result of the deck just studied, or null when its session is not this deck's or never had a card. */
export function finishedResult(
  deck: RunDeck | null,
  session: Pick<StudySessionDto, "deckId" | "startedEmpty" | "progress"> | null,
  log: readonly GradeLogEntry[],
  activeMs: number,
): DeckResult | null {
  if (!deck || !session || session.deckId !== deck.id || session.startedEmpty) return null
  return resultOf(deck, session, log, activeMs)
}

/** The tracker over the whole set, counting decks not yet started by what the library said was due. */
export function trackerOf(
  run: RunProgress,
  session: Pick<StudySessionDto, "progress"> | null,
): { done: number; total: number } {
  const current = run.order[run.current]
  const doneBefore = run.results.reduce((sum, r) => sum + r.completed, 0)
  const plannedBefore = run.results.reduce((sum, r) => sum + r.planned, 0)
  const ahead = remaining(run).reduce((sum, deck) => sum + deck.due, 0)
  const here = session ? session.progress.total : (current?.due ?? 0)
  return { done: doneBefore + (session?.progress.completed ?? 0), total: plannedBefore + here + ahead }
}

export function sumTotals(results: readonly DeckResult[]): Totals {
  const grades: GradeTally = { ...EMPTY_TALLY }
  let cards = 0
  let seconds = 0
  let firstTry = 0
  for (const r of results) {
    cards += r.cards
    seconds += r.seconds
    firstTry += r.firstTry
    for (const g of Object.keys(grades) as ReviewGrade[]) grades[g] += r.grades[g]
  }
  return { cards, seconds, firstTry, grades }
}

export function firstTryPercent(firstTry: number, cards: number): number {
  return cards === 0 ? 0 : Math.round((firstTry / cards) * 100)
}

/** Whole minutes for display, never less than one for anything that took time. */
export function minutesOf(seconds: number): number {
  return seconds <= 0 ? 0 : Math.max(1, Math.round(seconds / 60))
}

/** Minutes to get through `cards` at the pace seen so far, or the library's own rate before any. */
export function minutesFor(cards: number, secondsPerCard: number): number {
  if (cards <= 0) return 0
  if (secondsPerCard <= 0) return estimatedMinutes(cards)
  return Math.max(1, Math.round((cards * secondsPerCard) / 60))
}

/** Everything a between decks screen shows, from the run so far and the deck that just finished. */
export function betweenModel(run: RunProgress, finished: DeckResult | null): BetweenModel {
  const results = finished ? [...run.results, finished] : run.results
  const pending = remaining(run)
  const totals = sumTotals(results)
  const secondsPerCard = totals.cards > 0 ? totals.seconds / totals.cards : 0
  const done = new Map(results.map((r) => [r.deck.id, r]))
  const bars: SetBar[] = []
  for (const deck of run.order) {
    const result = done.get(deck.id)
    if (result) bars.push({ deck, state: "done", weight: Math.max(result.planned, deck.due) })
    else if (run.skipped.has(deck.id)) bars.push({ deck, state: "skipped", weight: deck.due })
    else if (pending[0]?.id === deck.id) bars.push({ deck, state: "next", weight: deck.due })
    else if (pending.includes(deck)) bars.push({ deck, state: "pending", weight: deck.due })
  }
  const cardsLeft = pending.reduce((sum, deck) => sum + deck.due, 0)
  return {
    last: pending.length === 0,
    finished,
    next: pending[0] ?? null,
    results,
    pending,
    deckCount: results.length + pending.length,
    bars,
    cardsLeft,
    minutesLeft: minutesFor(cardsLeft, secondsPerCard),
    totals,
    secondsPerCard,
  }
}

/** The unit of the minutes format on its own, so a figure and its unit can be styled apart. */
export function minutesUnit(fc: (key: string, params?: Record<string, string | number>) => string): string {
  return fc("BetweenMinutesFormat", { 0: "" }).trim()
}
