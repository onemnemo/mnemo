// @vitest-environment jsdom

/**
 * A session in a panel answers keys only while focus is in the panel, so typing in the page
 * beside it never grades a card, and it leaves through the panel's own exit rather than the router.
 */

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CardDto, StudySessionDto } from "@/api/types"
import { navigate } from "@/app/router"

import { SessionPage } from "./SessionPage"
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

vi.mock("@/i18n/useT", () => {
  const t = (_ns: string, key: string) => key
  return { useT: () => t }
})
vi.mock("@/settings/store", () => ({ useSettingValue: (_key: string, fallback: string) => fallback }))
vi.mock("@/components/icon/AppIcon", () => ({ AppIcon: ({ name }: { name: string }) => <span data-icon={name} /> }))
vi.mock("../deck/api", () => ({ useFlagCards: () => ({ mutateAsync: vi.fn() }) }))
vi.mock("@/app/router", () => ({ navigate: vi.fn() }))
vi.mock("@/lib/modal", () => ({ isModalOpen: () => false }))
vi.mock("./components/EndPanel", () => ({ EndPanel: () => null }))
vi.mock("./components/SessionTopbar", () => ({ SessionTopbar: () => null }))
vi.mock("@/keybinds/local", () => ({
  useLocalActions: () => (event: KeyboardEvent) =>
    event.key === " " ? { actionId: "flashcards-session.reveal" } : null,
}))

const CARD: CardDto = {
  id: "c1",
  deckId: "d1",
  type: "classic",
  front: "front",
  back: "A",
  tags: [],
  state: "active",
  isFlagged: false,
  attachments: [],
  createdAt: "",
  updatedAt: "",
}

function session(current: CardDto | null): StudySessionDto {
  return {
    sessionId: "s1",
    deckId: "d1",
    deckName: "Deck",
    mode: "review",
    scope: "due",
    writesSchedule: true,
    autoReveal: "off",
    startedEmpty: false,
    isFinished: current === null,
    canUndo: false,
    graded: 0,
    current,
    progress: { new: 1, learning: 0, due: 0, completed: 0, total: 1 },
    intervals: { again: "1m", hard: "5m", good: "10m", easy: "4d" },
  }
}

let host: HTMLDivElement
let root: Root
const onExit = vi.fn()

function mount(exit: () => void = onExit): void {
  act(() => {
    root.render(
      <StrictMode>
        <div data-peek="overlay">
          <button data-testid="peek-header" />
          <SessionPage deckId="d1" mode="review" scope="due" embedded={{ onExit: exit }} />
        </div>
        <input data-testid="page-field" />
      </StrictMode>,
    )
  })
}

const press = (target: Element) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }))
  })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.startSession.mockResolvedValue(session(CARD))
  mocks.endSession.mockResolvedValue(undefined)
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useSession.setState({ status: "idle", session: null, revealed: false, overlays: {}, busy: false })
})

describe("a study session inside a panel", () => {
  it("ignores a key pressed outside the panel", async () => {
    mount()
    await vi.waitFor(() => expect(useSession.getState().status).toBe("ready"))

    press(document.body)
    press(host.querySelector('[data-testid="page-field"]')!)

    expect(useSession.getState().revealed).toBe(false)
  })

  it("answers a key pressed inside the panel", async () => {
    mount()
    await vi.waitFor(() => expect(useSession.getState().status).toBe("ready"))

    press(host.querySelector("[data-peek] [tabindex]")!)

    expect(useSession.getState().revealed).toBe(true)
  })

  it("ignores a key pressed in the panel but outside the session, as when it is folded", async () => {
    mount()
    await vi.waitFor(() => expect(useSession.getState().status).toBe("ready"))

    press(host.querySelector('[data-testid="peek-header"]')!)

    expect(useSession.getState().revealed).toBe(false)
  })

  it("keeps one session when the host passes a new exit on every render", async () => {
    mount()
    await vi.waitFor(() => expect(useSession.getState().status).toBe("ready"))

    mount(() => undefined)
    mount(() => undefined)

    expect(mocks.startSession).toHaveBeenCalledTimes(1)
    expect(mocks.endSession).not.toHaveBeenCalled()
  })

  it("takes focus when the session begins, so the keys work straight away", async () => {
    mount()
    await vi.waitFor(() => expect(useSession.getState().status).toBe("ready"))

    expect(host.querySelector("[data-peek]")!.contains(document.activeElement)).toBe(true)
  })

  it("leaves through the panel's exit when the host has lost the session", async () => {
    mocks.startSession.mockRejectedValue(new Error("gone"))
    mount()

    await vi.waitFor(() => expect(onExit).toHaveBeenCalled())
    expect(navigate).not.toHaveBeenCalled()
  })
})
