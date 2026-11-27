// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { modelOf } from "@/app/tabs/model"
import { tabs } from "@/app/tabs/store"
import { useSettingsDialog } from "@/settings/dialog-store"

import { useCommandRunner, type CommandRunner } from "./useCommandRunner"

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  setPreference: vi.fn(),
  createNote: vi.fn(),
  createMap: vi.fn(),
  decks: [] as Array<{ id: string; name: string; dueCounts: { total: number } }>,
  items: [] as Array<{ id: string; kind: string; folderId: string | null }>,
}))

vi.mock("@/app/router", () => ({ navigate: mocks.navigate }))
vi.mock("@/flashcards/api", () => ({
  useDecksQuery: () => ({ data: mocks.decks }),
  useAggregateDueQuery: () => ({ data: { total: 7 } }),
  useCreateDeck: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock("@/library/api", () => ({
  useCreateLibraryFolder: () => ({ mutateAsync: vi.fn() }),
  useLibraryData: () => ({ items: mocks.items }),
}))
vi.mock("@/mindmap/api", () => ({ useCreateMindmap: () => ({ mutateAsync: mocks.createMap }) }))
vi.mock("@/notes/api", () => ({ useCreateNote: () => ({ mutateAsync: mocks.createNote }) }))
vi.mock("@/stores/theme", () => ({
  useThemeStore: Object.assign((select: (s: { preference: string }) => unknown) => select({ preference: "dark" }), {
    getState: () => ({ setPreference: mocks.setPreference }),
  }),
}))

let root: Root
let runner: CommandRunner

function Probe() {
  runner = useCommandRunner()
  return null
}

function deck(id: string, total: number) {
  return { id, name: id, dueCounts: { total } }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.decks = [deck("quiet", 0), deck("busy", 30), deck("some", 5)]
  mocks.items = []
  tabs.start(modelOf(["overview"], 0))
  root = createRoot(document.createElement("div"))
  act(() => root.render(<Probe />))
})

describe("useCommandRunner", () => {
  it("goes to the trash and to the card browser", () => {
    runner.run("go-trash")
    runner.run("browse")
    expect(mocks.navigate.mock.calls).toEqual([["trash"], ["flashcard-browse"]])
  })

  it("opens the settings dialog instead of a page", () => {
    runner.run("go-settings")
    expect(useSettingsDialog.getState().open).toBe(true)
    expect(mocks.navigate).not.toHaveBeenCalled()
    useSettingsDialog.getState().close()
  })

  it("studies every deck with work when several are due", () => {
    runner.run("study")
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "all", "review", "due")
  })

  it("studies the one deck itself when only it has work", () => {
    mocks.decks = [deck("busy", 5), deck("quiet", 0)]
    act(() => root.render(<Probe />))
    runner.run("study")
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "busy", "review", "due")
  })

  it("reviews the deck itself when nothing is due", () => {
    mocks.decks = [deck("quiet", 0)]
    act(() => root.render(<Probe />))
    runner.run("study")
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "quiet", "review", "all")
  })

  it("opens the decks page when there are no decks", () => {
    mocks.decks = []
    act(() => root.render(<Probe />))
    runner.run("study")
    expect(mocks.navigate).toHaveBeenCalledWith("flashcards")
  })

  it("crams the chosen deck on its due cards, and offers only decks with some", () => {
    expect(runner.choices("decks").map((choice) => choice.value)).toEqual(["busy", "some"])
    runner.run("cram", "some")
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "some", "cram", "due")
  })

  it("sets the chosen theme", () => {
    runner.run("theme", "light")
    expect(mocks.setPreference).toHaveBeenCalledWith("light")
  })

  it("creates a page in the folder of the page being looked at", async () => {
    mocks.items = [{ id: "n1", kind: "note", folderId: "f1" }]
    mocks.createNote.mockResolvedValue({ id: "new" })
    tabs.visit("notes/n1")
    act(() => root.render(<Probe />))
    runner.run("new-page")
    await act(async () => undefined)
    expect(mocks.createNote).toHaveBeenCalledWith({ folderId: "f1" })
    expect(mocks.navigate).toHaveBeenCalledWith("notes", "new")
  })

  it("makes a map at once in the folder of the page being looked at, with no question first", async () => {
    mocks.items = [{ id: "n1", kind: "note", folderId: "f1" }]
    mocks.createMap.mockResolvedValue({ id: "m1" })
    tabs.visit("notes/n1")
    act(() => root.render(<Probe />))
    runner.run("new-map")
    await act(async () => undefined)
    expect(mocks.createMap).toHaveBeenCalledWith({ title: expect.any(String), folderId: "f1" })
    expect(mocks.navigate).toHaveBeenCalledWith("mindmap", "m1")
  })
})
