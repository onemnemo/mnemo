import { beforeEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/api/client"
import type { CardDto, StudySessionDto } from "@/api/types"

const mocks = vi.hoisted(() => ({
  gradeCard: vi.fn(),
  undoGrade: vi.fn(),
  startSession: vi.fn(),
  endSession: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}))

vi.mock("./api", () => ({
  gradeCard: mocks.gradeCard,
  undoGrade: mocks.undoGrade,
  startSession: mocks.startSession,
  endSession: mocks.endSession,
}))

vi.mock("@/stores/toast", () => ({
  toast: { warning: mocks.warning, info: mocks.info },
}))

import { shownCard, useSession } from "./store"

function card(id: string): CardDto {
  return {
    id,
    deckId: "d1",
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

function session(over: Partial<StudySessionDto> = {}): StudySessionDto {
  return {
    sessionId: "s1",
    revision: 4,
    deckId: "d1",
    deckName: "Deck",
    mode: "review",
    scope: "due",
    writesSchedule: true,
    autoReveal: "off",
    startedEmpty: false,
    isFinished: false,
    canUndo: true,
    graded: 0,
    current: card("c1"),
    progress: { new: 0, learning: 0, due: 1, completed: 0, total: 1 },
    intervals: null,
    ...over,
  }
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(() => {
  vi.clearAllMocks()
  useSession.setState({
    status: "ready",
    session: session(),
    revealed: true,
    overlays: {},
    busy: false,
  })
})

describe("retry after a later action", () => {
  it("counts the saved grade when a different choice follows a lost reply", async () => {
    useSession.setState({ log: [] })
    mocks.gradeCard.mockRejectedValueOnce(new ApiError("lost", 500))
    await useSession.getState().grade("again")
    mocks.gradeCard.mockResolvedValueOnce({ ...session({ revision: 5, graded: 1 }), lastGrade: "again" })
    await useSession.getState().grade("good")
    expect(useSession.getState().log).toEqual([{ cardId: "c1", grade: "again" }])
  })

  it("does not apply an old grade toast to a new turn of the same card", async () => {
    mocks.gradeCard.mockRejectedValueOnce(new ApiError("lost", 500))
    await useSession.getState().grade("good")
    const retry = mocks.warning.mock.calls[0][1].primary.onClick
    mocks.gradeCard.mockResolvedValueOnce(session({ revision: 5, graded: 1 }))
    await useSession.getState().grade("good")
    useSession.getState().reveal()
    retry()
    await flush()
    expect(mocks.gradeCard).toHaveBeenCalledTimes(2)
    expect(useSession.getState().revealed).toBe(true)
  })

  it("does not apply a stale undo toast to a previous review", async () => {
    useSession.setState({ session: session({ graded: 2 }) })
    mocks.undoGrade.mockRejectedValueOnce(new ApiError("lost", 500))
    await useSession.getState().undo()
    const retry = mocks.warning.mock.calls[0][1].primary.onClick
    mocks.undoGrade.mockResolvedValueOnce(session({ revision: 5, graded: 1 }))
    await useSession.getState().undo()
    retry()
    await flush()
    expect(mocks.undoGrade).toHaveBeenCalledTimes(2)
  })
})

describe("useSession grade failure", () => {
  it("leaves the card revealed and offers a retry instead of silently un-revealing it", async () => {
    mocks.gradeCard.mockRejectedValue(new ApiError("boom", 500))

    await useSession.getState().grade("good")

    expect(useSession.getState().revealed).toBe(true)
    expect(useSession.getState().busy).toBe(false)
    expect(mocks.warning).toHaveBeenCalledTimes(1)
    const options = mocks.warning.mock.calls[0][1]
    expect(options.primary).toBeDefined()
  })

  it("retries the same grade for the same card through the toast's retry action", async () => {
    mocks.gradeCard.mockRejectedValueOnce(new ApiError("boom", 500))
    const next = session({ current: card("c2"), graded: 1 })
    mocks.gradeCard.mockResolvedValueOnce(next)

    await useSession.getState().grade("good")
    const options = mocks.warning.mock.calls[0][1]
    options.primary.onClick()
    await flush()

    expect(mocks.gradeCard).toHaveBeenCalledTimes(2)
    expect(mocks.gradeCard).toHaveBeenNthCalledWith(1, "s1", { cardId: "c1", grade: "good", revision: 4 })
    expect(mocks.gradeCard).toHaveBeenNthCalledWith(2, "s1", { cardId: "c1", grade: "good", revision: 4 })
    expect(useSession.getState().session).toEqual(next)
  })

  it("starts a fresh session and says so when the host no longer knows this one", async () => {
    mocks.startSession.mockResolvedValue(session())
    await useSession.getState().start("d1", "cram", "all")
    useSession.setState({ revealed: true, log: [{ cardId: "c0", grade: "good" }] })
    mocks.startSession.mockResolvedValue(session({ sessionId: "s2" }))
    mocks.gradeCard.mockRejectedValue(new ApiError("not found", 404))

    await useSession.getState().grade("good")

    expect(mocks.startSession).toHaveBeenLastCalledWith({ deckId: "d1", mode: "cram", scope: "all" })
    expect(useSession.getState().status).toBe("ready")
    expect(useSession.getState().session?.sessionId).toBe("s2")
    expect(useSession.getState().log).toEqual([{ cardId: "c0", grade: "good" }])
    expect(mocks.info).toHaveBeenCalledTimes(1)
  })

  it("says the session ended when no new one can be started", async () => {
    mocks.startSession.mockResolvedValue(session())
    await useSession.getState().start("d1", "review", "due")
    useSession.setState({ revealed: true })
    mocks.startSession.mockRejectedValue(new ApiError("not found", 404))
    mocks.gradeCard.mockRejectedValue(new ApiError("not found", 404))

    await useSession.getState().grade("good")

    expect(useSession.getState().status).toBe("gone")
    expect(mocks.warning).toHaveBeenCalledTimes(1)
  })
})

describe("useSession undo failure", () => {
  it("clears busy and offers a retry on a non-404 failure", async () => {
    mocks.undoGrade.mockRejectedValue(new ApiError("boom", 500))

    await useSession.getState().undo()

    expect(useSession.getState().busy).toBe(false)
    expect(useSession.getState().status).toBe("ready")
    expect(mocks.warning).toHaveBeenCalledTimes(1)
  })

  it("retries undo for the same session through the toast's retry action", async () => {
    mocks.undoGrade.mockRejectedValueOnce(new ApiError("boom", 500))
    const next = session({ canUndo: false })
    mocks.undoGrade.mockResolvedValueOnce(next)
    useSession.setState({ session: session({ graded: 1 }) })

    await useSession.getState().undo()
    const options = mocks.warning.mock.calls[0][1]
    options.primary.onClick()
    await flush()

    expect(mocks.undoGrade).toHaveBeenCalledTimes(2)
    expect(mocks.undoGrade).toHaveBeenNthCalledWith(1, "s1", 4)
    expect(mocks.undoGrade).toHaveBeenNthCalledWith(2, "s1", 4)
    expect(useSession.getState().session).toEqual(next)
  })
})

describe("useSession undo the host refused", () => {
  const log = [
    { cardId: "a", grade: "good" as const },
    { cardId: "b", grade: "hard" as const },
  ]

  it("keeps the review and the card as it was, and says why", async () => {
    useSession.setState({ session: session({ graded: 2 }), log })
    mocks.undoGrade.mockResolvedValueOnce(session({ graded: 2 }))

    await useSession.getState().undo()

    const state = useSession.getState()
    expect(state.log.map((entry) => entry.cardId)).toEqual(["a", "b"])
    expect(state.revealed).toBe(true)
    expect(state.busy).toBe(false)
    expect(mocks.warning).toHaveBeenCalledTimes(1)
    expect(mocks.warning.mock.calls[0][1].primary).toBeUndefined()
  })

  it("logs no review for a card the host could not grade, so undo finds the right one", async () => {
    useSession.setState({ session: session({ graded: 1 }), log: [{ cardId: "a", grade: "good" }] })
    mocks.gradeCard.mockResolvedValueOnce(session({ graded: 1, current: card("c2") }))

    await useSession.getState().grade("easy")

    expect(useSession.getState().log.map((entry) => entry.cardId)).toEqual(["a"])
  })

  it("lets the next undo take back the review before the kept one", async () => {
    useSession.setState({ session: session({ graded: 2 }), log })
    mocks.undoGrade.mockResolvedValueOnce(session({ graded: 2 }))
    mocks.undoGrade.mockResolvedValueOnce(session({ graded: 1, canUndo: false }))

    await useSession.getState().undo()
    await useSession.getState().undo()

    expect(useSession.getState().log.map((entry) => entry.cardId)).toEqual(["b"])
    expect(useSession.getState().session?.canUndo).toBe(false)
  })
})

describe("useSession overlays", () => {
  const edited = { ...card("c1"), front: "NEW", back: "NEW A" }
  const snapshot = session({ current: { ...card("c1"), front: "OLD" }, graded: 1 })

  it("shows the edited text when Again brings the same card straight back", async () => {
    useSession.getState().overlayCard(edited)
    mocks.gradeCard.mockResolvedValueOnce(snapshot)

    await useSession.getState().grade("again")

    expect(shownCard(useSession.getState())?.front).toBe("NEW")
    expect(useSession.getState().revealed).toBe(false)
  })

  it("shows the edited text when undo brings the card back from the next one", async () => {
    useSession.getState().overlayCard(edited)
    mocks.gradeCard.mockResolvedValueOnce(session({ current: card("c2"), graded: 1 }))
    mocks.undoGrade.mockResolvedValueOnce({ ...snapshot, graded: 0 })

    await useSession.getState().grade("good")
    expect(shownCard(useSession.getState())?.id).toBe("c2")
    await useSession.getState().undo()

    expect(shownCard(useSession.getState())?.front).toBe("NEW")
  })

  it("keeps a flag set on the study screen when the card comes round again", async () => {
    useSession.getState().setFlagged(true)
    mocks.gradeCard.mockResolvedValueOnce(snapshot)

    await useSession.getState().grade("again")

    expect(shownCard(useSession.getState())?.isFlagged).toBe(true)
  })

  it("shows the next card as the server sent it, not the previous card's edit", async () => {
    useSession.getState().overlayCard(edited)
    mocks.gradeCard.mockResolvedValueOnce(session({ current: card("c2"), graded: 1 }))

    await useSession.getState().grade("good")

    expect(shownCard(useSession.getState())).toEqual(card("c2"))
  })

  it("forgets every edit when the session ends", async () => {
    useSession.getState().overlayCard(edited)
    mocks.endSession.mockResolvedValueOnce(undefined)

    await useSession.getState().end()
    useSession.setState({ status: "ready", session: snapshot })

    expect(shownCard(useSession.getState())?.front).toBe("OLD")
  })
})

describe("useSession start overlap", () => {
  it("sends a second start only after the first settles and ends the first's session", async () => {
    const resolvers: ((value: StudySessionDto) => void)[] = []
    mocks.startSession.mockImplementation(
      () => new Promise<StudySessionDto>((resolve) => resolvers.push(resolve)),
    )
    mocks.endSession.mockResolvedValue(undefined)

    const first = useSession.getState().start("d1", "review", "due")
    await vi.waitFor(() => expect(resolvers).toHaveLength(1))
    await useSession.getState().end()
    const second = useSession.getState().start("d1", "review", "due")
    await flush()

    expect(mocks.startSession).toHaveBeenCalledTimes(1)

    resolvers[0]!(session({ sessionId: "first" }))
    await first
    expect(mocks.endSession).toHaveBeenCalledWith("first")

    await vi.waitFor(() => expect(resolvers).toHaveLength(2))
    resolvers[1]!(session({ sessionId: "second" }))
    await second

    expect(useSession.getState().status).toBe("ready")
    expect(useSession.getState().session?.sessionId).toBe("second")
  })
})

describe("useSession start window", () => {
  it("sends the ahead window only when one is asked for", async () => {
    mocks.startSession.mockResolvedValue(session())

    await useSession.getState().start("d1", "review", "due")
    await useSession.getState().start("d1", "review", "due", 3)

    expect(mocks.startSession).toHaveBeenNthCalledWith(1, { deckId: "d1", mode: "review", scope: "due" })
    expect(mocks.startSession).toHaveBeenNthCalledWith(2, { deckId: "d1", mode: "review", scope: "due", aheadDays: 3 })
  })
})
