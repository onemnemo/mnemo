import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { navigate } from "@/app/router"
import { useLibraryData } from "@/library/api"

import { useDecksQuery, useReviewForecastQuery } from "../api"
import { betweenModel, advance, resultOf, runSet, skipNext, startRun, trackerOf, type RunProgress } from "./run"
import { SessionPage, type RunControls } from "./SessionPage"
import { isActive } from "./session"
import { useSession } from "./store"

/** Study all: every deck with work today, one session per deck in turn, each keeping its own limits. */
export function StudyAllPage() {
  const decks = useDecksQuery()
  const library = useLibraryData()
  const forecast = useReviewForecastQuery(2)
  const [run, setRun] = useState<RunProgress | null>(null)
  const [ended, setEnded] = useState(false)
  const runRef = useRef(run)
  runRef.current = run
  const session = useSession((s) => s.session)
  const log = useSession((s) => s.log)
  const activeMs = useSession((s) => s.activeMs)

  // The set is fixed when the run begins, so a refetch mid-run never reorders the decks.
  useEffect(() => {
    if (run || !decks.isSuccess) return
    const set = runSet(decks.data)
    if (set.length === 0) navigate("flashcards", { replace: true })
    else setRun(startRun(set))
  }, [run, decks.isSuccess, decks.data])

  const current = run?.order[run.current] ?? null
  const mine = session && current && session.deckId === current.id ? session : null
  const finished = mine !== null && !isActive(mine)
  const result = finished && current && !mine.startedEmpty ? resultOf(current, mine, log, activeMs) : null

  const exit = useCallback(() => navigate("flashcards", { replace: true }), [])

  const onContinue = useCallback(() => {
    const old = runRef.current
    if (!old) return
    const state = useSession.getState()
    const deck = old.order[old.current]
    const done = state.session && deck && state.session.deckId === deck.id && !state.session.startedEmpty
    setRun(advance(old, done && state.session ? resultOf(deck, state.session, state.log, state.activeMs) : null))
  }, [])

  const onSkip = useCallback(() => {
    if (runRef.current) setRun(skipNext(runRef.current))
  }, [])

  const onDeckFailed = useCallback(() => {
    const old = runRef.current
    if (!old) return
    const next = advance(old, null)
    if (next.current < old.order.length) setRun(next)
    else if (old.results.length > 0) setEnded(true)
    else exit()
  }, [exit])

  // A deck with nothing to study after its limits is passed over without a screen of its own.
  const emptyHere = finished && mine.startedEmpty
  const hasNext = run ? run.order.slice(run.current + 1).some((d) => !run.skipped.has(d.id)) : false
  useEffect(() => {
    if (emptyHere && hasNext) onContinue()
  }, [emptyHere, hasNext, onContinue])

  // The deck's Host session ends as its last card is answered, so time on this screen is not study.
  useEffect(() => {
    if (finished) void useSession.getState().release()
  }, [finished])

  const last = run !== null && (ended || (finished && !hasNext))
  const tomorrowQuery = forecast.refetch
  useEffect(() => {
    if (last) void tomorrowQuery()
  }, [last, tomorrowQuery])

  const folderNames = useMemo(() => new Map(library.folders.map((f) => [f.id, f.name])), [library.folders])
  const tomorrow = forecast.data && forecast.data.length > 1 ? forecast.data[1].due : null

  if (!run || !current) return <div className="min-h-full bg-canvas" />

  const hasResults = run.results.length > 0 || result !== null
  const between =
    ended || (finished && (hasNext || hasResults))
      ? { model: betweenModel(run, ended ? null : result), folderNames, tomorrow }
      : null

  const controls: RunControls = {
    tracker: trackerOf(run, mine),
    between,
    onContinue,
    onSkip,
    onExit: exit,
    onDeckFailed,
  }

  return <SessionPage key={current.id} deckId={current.id} mode="review" scope="due" run={controls} />
}
