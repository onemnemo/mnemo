// @vitest-environment jsdom

/**
 * Study all runs every deck with work, one host session per deck, in the library's due order. This
 * drives the page against a fake host: each deck holds a few cards, so a run is a handful of grades.
 */

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CardDto, StartStudySessionDto, StudySessionDto } from "@/api/types"
import { navigate } from "@/app/router"

import { BETWEEN_LOOK_KEY } from "./between-look"
import { StudyAllPage } from "./StudyAllPage"
import { useSession } from "./store"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  startSession: vi.fn(),
  endSession: vi.fn(),
  gradeCard: vi.fn(),
  undoGrade: vi.fn(),
  fetchCard: vi.fn(),
}))

vi.mock("./api", () => ({
  startSession: mocks.startSession,
  endSession: mocks.endSession,
  gradeCard: mocks.gradeCard,
  undoGrade: mocks.undoGrade,
  fetchCard: mocks.fetchCard,
}))

const deckOf = (id: string, name: string, due: number) => ({
  id,
  name,
  folderId: null,
  icon: null,
  lastStudied: null,
  dueCounts: { new: 0, learning: 0, due, total: due },
})
const DECKS = [deckOf("small", "Small", 1), deckOf("idle", "Idle", 0), deckOf("big", "Big", 2), deckOf("mid", "Mid", 1)]

vi.mock("../api", () => ({
  useDecksQuery: () => ({ isSuccess: true, data: DECKS }),
  useReviewForecastQuery: () => ({ data: [{ day: "a", due: 3, new: 0 }, { day: "b", due: 9, new: 0 }], refetch: vi.fn() }),
}))
vi.mock("@/library/api", () => ({ useLibraryData: () => ({ folders: [] }) }))
vi.mock("@/i18n/useT", () => {
  const t = (_ns: string, key: string, params?: Record<string, string | number>) =>
    params ? `${key}:${Object.values(params).join("|")}` : key
  return { useT: () => t }
})
vi.mock("@/i18n/store", () => ({
  useI18nStore: Object.assign((select: (state: { language: string }) => unknown) => select({ language: "en" }), {
    getState: () => ({ language: "en", bundle: {} }),
  }),
}))
vi.mock("@/settings/store", () => ({ useSettingValue: (_key: string, fallback: string) => fallback }))
vi.mock("@/components/icon/AppIcon", () => ({ AppIcon: ({ name }: { name: string }) => <span data-icon={name} /> }))
vi.mock("../deck/api", () => ({ useFlagCards: () => ({ mutateAsync: vi.fn() }) }))
vi.mock("@/app/router", () => ({ navigate: vi.fn() }))
vi.mock("@/lib/modal", () => ({ isModalOpen: () => false }))
vi.mock("@/stores/dialog", () => ({ dialog: { confirm: vi.fn(() => Promise.resolve(true)) } }))
vi.mock("../presets/store", () => ({ useReviewSettings: { getState: () => ({ open: vi.fn() }) } }))
vi.mock("@/keybinds/local", () => {
  const actions: Record<string, string> = { " ": "reveal", Escape: "close", z: "undo" }
  return {
    useLocalActions: () => (event: KeyboardEvent) =>
      actions[event.key] ? { actionId: `flashcards-session.${actions[event.key]}` } : null,
  }
})

const NAMES = Object.fromEntries(DECKS.map((d) => [d.id, d.name]))
const SIZES: Record<string, number> = { small: 1, big: 2, mid: 1 }

function card(deckId: string, n: number): CardDto {
  return {
    id: `${deckId}-${String(n)}`,
    deckId,
    type: "classic",
    front: "Q",
    back: "A",
    tags: [],
    state: "active",
    isFlagged: false,
    attachments: [],
    createdAt: "",
    updatedAt: "",
  }
}

function sessionFor(deckId: string, graded: number): StudySessionDto {
  const total = SIZES[deckId]
  const current = graded < total ? card(deckId, graded) : null
  return {
    sessionId: `${deckId}-s`,
    deckId,
    deckName: NAMES[deckId],
    mode: "review",
    scope: "due",
    writesSchedule: true,
    autoReveal: "off",
    startedEmpty: false,
    isFinished: current === null,
    canUndo: graded > 0,
    graded,
    current,
    progress: { new: 0, learning: 0, due: total - graded, completed: graded, total },
    intervals: current ? { again: "1m", hard: "5m", good: "10m", easy: "4d" } : null,
  }
}

let host: HTMLDivElement
let root: Root
const graded: Record<string, number> = {}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  for (const id of Object.keys(SIZES)) graded[id] = 0
  mocks.startSession.mockImplementation((body: StartStudySessionDto) => Promise.resolve(sessionFor(body.deckId, 0)))
  mocks.endSession.mockResolvedValue(undefined)
  mocks.gradeCard.mockImplementation((sessionId: string) => {
    const deckId = sessionId.replace("-s", "")
    graded[deckId] += 1
    return Promise.resolve(sessionFor(deckId, graded[deckId]))
  })
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useSession.setState({ status: "idle", session: null, revealed: false, overlays: {}, busy: false, log: [], activeMs: 0, mark: null })
})

const press = (key: string) =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
    await Promise.resolve()
  })

const settle = () =>
  act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve()
  })

async function mount(strict = false) {
  await act(async () => {
    root.render(strict ? <StrictMode><StudyAllPage /></StrictMode> : <StudyAllPage />)
  })
  await settle()
}

/** Reveals and grades every card the deck on screen holds. */
async function finishDeck(cards: number) {
  for (let i = 0; i < cards; i++) {
    await press(" ")
    await press(" ")
    await settle()
  }
}

const startedDecks = () => mocks.startSession.mock.calls.map(([body]) => (body as StartStudySessionDto).deckId)
const bar = () => host.querySelector("button.bg-solid")?.textContent ?? ""
const tracker = () => host.querySelector("header")?.textContent ?? ""

describe("Study all", () => {
  it("starts the deck with the most due and leaves decks with nothing out", async () => {
    await mount()
    expect(startedDecks()).toEqual(["big"])
  })

  it("holds at the screen between decks until the reader continues", async () => {
    await mount()
    await finishDeck(2)

    expect(host.querySelector("[data-between]")).not.toBeNull()
    expect(bar()).toContain("BetweenContinueWith:Mid")
    expect(startedDecks()).toEqual(["big"])

    await press(" ")
    await settle()
    expect(startedDecks()).toEqual(["big", "mid"])
    expect(host.querySelector("[data-between]")).toBeNull()
  })

  it("counts the tracker over the whole set, not the deck on screen", async () => {
    await mount()
    expect(tracker()).toContain("StudyProgressFormat:0|4")

    await finishDeck(1)
    expect(tracker()).toContain("StudyProgressFormat:1|4")

    await finishDeck(1)
    expect(tracker()).toContain("StudyProgressFormat:2|4")

    await press(" ")
    await settle()
    expect(tracker()).toContain("StudyProgressFormat:2|4")
    await finishDeck(1)
    expect(tracker()).toContain("StudyProgressFormat:3|4")
  })

  it("skips the next deck with S and carries on with the one after", async () => {
    await mount()
    await finishDeck(2)
    expect(bar()).toContain("Mid")

    await press("s")
    expect(bar()).toContain("BetweenContinueWith:Small")
    expect(tracker()).toContain("StudyProgressFormat:2|3")

    await press(" ")
    await settle()
    expect(startedDecks()).toEqual(["big", "small"])
  })

  it("ends on Back to Flashcards after the last deck, and Enter leaves", async () => {
    await mount()
    await finishDeck(2)
    await press(" ")
    await settle()
    await finishDeck(1)
    await press(" ")
    await settle()
    await finishDeck(1)

    expect(host.querySelector("[data-between]")).not.toBeNull()
    expect(bar()).toContain("BetweenBackToFlashcards")
    expect(startedDecks()).toEqual(["big", "mid", "small"])
    expect(tracker()).toContain("StudyProgressFormat:4|4")

    await press("Enter")
    expect(navigate).toHaveBeenCalledWith("flashcards", { replace: true })
  })

  it("ends straight away when the last deck is skipped", async () => {
    await mount()
    await finishDeck(2)
    await press("s")
    await press("s")

    expect(bar()).toContain("BetweenBackToFlashcards")
  })

  it("stops on Escape from between decks without starting another", async () => {
    await mount()
    await finishDeck(2)
    await press("Escape")
    await settle()

    expect(navigate).toHaveBeenCalledWith("flashcards", { replace: true })
    expect(startedDecks()).toEqual(["big"])
  })

  it("shows the look the reader chose", async () => {
    localStorage.setItem(BETWEEN_LOOK_KEY, "ledger")
    await mount()
    await finishDeck(2)

    expect(host.querySelector("[data-between]")?.getAttribute("data-between")).toBe("ledger")
  })

  it("ends each deck's host session once, as its last card is answered", async () => {
    await mount()
    await finishDeck(2)
    expect(mocks.endSession.mock.calls).toEqual([["big-s"]])

    await press(" ")
    await settle()
    expect(mocks.endSession.mock.calls).toEqual([["big-s"]])

    await finishDeck(1)
    await press(" ")
    await settle()
    await finishDeck(1)
    await press("Enter")
    await settle()
    expect(mocks.endSession.mock.calls.map(([id]) => id).sort()).toEqual(["big-s", "mid-s", "small-s"])
  })

  it("does not undo across the between screen", async () => {
    await mount()
    await finishDeck(2)
    await press("z")
    await settle()

    expect(mocks.undoGrade).not.toHaveBeenCalled()
    expect(host.querySelector("[data-between]")).not.toBeNull()
  })

  it("passes over a deck with nothing to study without a screen of its own", async () => {
    mocks.startSession.mockImplementation((body: StartStudySessionDto) =>
      Promise.resolve(
        body.deckId === "mid"
          ? { ...sessionFor("mid", 1), startedEmpty: true, isFinished: true, current: null, intervals: null }
          : sessionFor(body.deckId, 0),
      ),
    )
    await mount()
    await finishDeck(2)
    await press(" ")
    await settle()
    await settle()

    expect(startedDecks()).toEqual(["big", "mid", "small"])
    expect(host.querySelector("[data-between]")).toBeNull()
  })

  it("leaves out a deck that fails to start and still starts the one after it", async () => {
    mocks.startSession.mockImplementation((body: StartStudySessionDto) =>
      body.deckId === "mid" ? Promise.reject(new Error("gone")) : Promise.resolve(sessionFor(body.deckId, 0)),
    )
    await mount()
    await finishDeck(2)
    await press(" ")
    await settle()
    await settle()

    expect(startedDecks()).toEqual(["big", "mid", "small"])
    expect(navigate).not.toHaveBeenCalled()
  })

  it("shows the day's totals when the last deck fails to start", async () => {
    mocks.startSession.mockImplementation((body: StartStudySessionDto) =>
      body.deckId === "small" ? Promise.reject(new Error("gone")) : Promise.resolve(sessionFor(body.deckId, 0)),
    )
    await mount()
    await finishDeck(2)
    await press(" ")
    await settle()
    await finishDeck(1)
    await press(" ")
    await settle()
    await settle()

    expect(host.querySelector("[data-between]")).not.toBeNull()
    expect(bar()).toContain("BetweenBackToFlashcards")
    expect(navigate).not.toHaveBeenCalled()
  })

  it("runs the same under StrictMode, one start per deck", async () => {
    await mount(true)
    await finishDeck(2)
    expect(host.querySelector("[data-between]")).not.toBeNull()

    await press(" ")
    await settle()
    expect(startedDecks().filter((id) => id === "mid")).toHaveLength(1)
    expect(startedDecks()[0]).toBe("big")
  })
})
