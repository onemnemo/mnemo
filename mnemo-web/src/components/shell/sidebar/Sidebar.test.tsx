// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Sidebar } from "./Sidebar"

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  togglePalette: vi.fn(),
  openImport: vi.fn(),
  tree: vi.fn(),
  decks: [] as unknown[],
  due: 0,
  trash: 0,
  createNote: vi.fn(),
  updateNote: vi.fn(),
  notes: [] as unknown[],
}))

vi.mock("@/app/router", () => ({ navigate: mocks.navigate, useHashRoute: () => "#/overview" }))
vi.mock("@/app/RouteLink", () => ({ RouteLink: (props: Record<string, unknown>) => <a {...props} /> }))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/keybinds/store", () => ({ useShortcutChord: () => "Primary+K" }))
vi.mock("@/library/LibraryTree", () => ({
  LibraryTree: ({ filter }: { filter: string }) => {
    mocks.tree(filter)
    return <div data-testid="tree">{filter}</div>
  },
}))
vi.mock("@/library/transfer", () => ({ openImport: mocks.openImport }))
vi.mock("@/inbox/InboxButton", () => ({ InboxButton: () => <button type="button" aria-label="InboxStub" /> }))
vi.mock("@/flashcards/api", () => ({
  useDecksQuery: () => ({ data: mocks.decks }),
  useAggregateDueQuery: () => ({ data: { total: mocks.due } }),
}))
vi.mock("@/notes/api", () => ({
  useCreateNote: () => ({ mutateAsync: mocks.createNote }),
  useNotesQuery: () => ({ data: mocks.notes }),
  useUpdateNoteMetadata: () => ({ mutateAsync: mocks.updateNote }),
}))
vi.mock("@/trash/api", () => ({ useTrashCountQuery: () => ({ data: { count: mocks.trash } }) }))
vi.mock("@/stores/palette", () => ({
  usePaletteStore: (select: (s: { toggle: () => void }) => unknown) => select({ toggle: mocks.togglePalette }),
}))
vi.mock("@/components/brand/BrandLogo", () => ({ BrandLogo: () => <span /> }))
vi.mock("@/components/ui/tooltip", () => ({ Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock("@/profile/ProfileMark", () => ({ ProfileMark: () => <span /> }))
vi.mock("@/profile/useProfileIdentity", () => ({ useProfileIdentity: () => ({ name: "Ada", colour: "", pictureUrl: null }) }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

function show(activeRoute: string, collapsed = false) {
  act(() => {
    root.render(
      <StrictMode>
        <Sidebar activeRoute={activeRoute} collapsed={collapsed} onToggle={() => {}} />
      </StrictMode>,
    )
  })
}

const tabs = () => Array.from(host.querySelectorAll<HTMLElement>('[role="radio"]'))
const selected = () => tabs().find((tab) => tab.getAttribute("aria-checked") === "true")?.getAttribute("aria-label")
const button = (label: string) =>
  Array.from(host.querySelectorAll<HTMLElement>("button, a")).find(
    (el) => el.getAttribute("aria-label") === label || el.textContent?.startsWith(label),
  )!

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  vi.clearAllMocks()
  mocks.decks = []
  mocks.due = 0
  mocks.trash = 0
  mocks.notes = []
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe("Sidebar", () => {
  it("lists the four modes and filters the tree by the one the route belongs to", () => {
    show("notes")
    expect(tabs().map((tab) => tab.getAttribute("aria-label"))).toEqual(["ModeHome", "ModeNotes", "ModeDecks", "ModeMaps"])
    expect(selected()).toBe("ModeNotes")
    expect(host.querySelector('[data-testid="tree"]')!.textContent).toBe("note")
  })

  it("shows the whole tree on Home", () => {
    show("overview")
    expect(selected()).toBe("ModeHome")
    expect(host.querySelector('[data-testid="tree"]')!.textContent).toBe("all")
  })

  it("opens the module page and filters when a mode is chosen", () => {
    show("overview")
    act(() => button("ModeMaps").click())
    expect(mocks.navigate).toHaveBeenCalledWith("mindmap")
    expect(host.querySelector('[data-testid="tree"]')!.textContent).toBe("map")
    act(() => button("ModeDecks").click())
    expect(mocks.navigate).toHaveBeenLastCalledWith("flashcards")
  })

  it("keeps the mode on a page that belongs to none", () => {
    show("notes")
    show("trash")
    expect(selected()).toBe("ModeNotes")
  })

  it("is a radio group with one tab stop that moves with the arrows, Home and End", () => {
    show("overview")
    expect(host.querySelector('[role="radiogroup"]')).not.toBeNull()
    act(() => {
      tabs()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }))
    })
    expect(selected()).toBe("ModeMaps")
    expect(mocks.navigate).toHaveBeenLastCalledWith("mindmap")
    act(() => {
      tabs()[3].dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }))
    })
    expect(selected()).toBe("ModeHome")
    expect(mocks.navigate).toHaveBeenLastCalledWith("overview")
  })

  it("is one tab stop and moves with the arrow keys", () => {
    show("overview")
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1])
    act(() => {
      tabs()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }))
    })
    expect(selected()).toBe("ModeNotes")
    expect(document.activeElement).toBe(tabs()[1])
    act(() => {
      tabs()[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }))
    })
    act(() => {
      tabs()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }))
    })
    expect(selected()).toBe("ModeMaps")
  })

  it("opens the command palette from the search row", () => {
    show("overview")
    expect(document.querySelectorAll("kbd")).toHaveLength(2)
    act(() => button("SearchLabel").click())
    expect(mocks.togglePalette).toHaveBeenCalledOnce()
  })

  it("shows Study with the due count once there are decks, and studies every deck with work", () => {
    mocks.decks = [
      { id: "a", name: "A", dueCounts: { total: 2 }, totalCards: 5, retentionPercent: 0, lastStudied: null },
      { id: "b", name: "B", dueCounts: { total: 9 }, totalCards: 5, retentionPercent: 0, lastStudied: null },
    ]
    mocks.due = 11
    show("overview")
    const study = button("Study")
    expect(study.textContent).toContain("11")
    act(() => study.click())
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "all", "review", "due")
  })

  it("lists favourite pages above the tree and unstars one", () => {
    mocks.notes = [
      { id: "n1", title: "Old", isFavorite: true, modifiedAt: "2026-01-01", folderId: null, parentNoteId: null, order: 0, emoji: null, cover: null, coverCrop: null, tags: [] },
      { id: "n2", title: "New", isFavorite: true, modifiedAt: "2026-02-01", folderId: null, parentNoteId: null, order: 1, emoji: null, cover: null, coverCrop: null, tags: [] },
      { id: "n3", title: "Plain", isFavorite: false, modifiedAt: "2026-03-01", folderId: null, parentNoteId: null, order: 2, emoji: null, cover: null, coverCrop: null, tags: [] },
    ]
    show("overview")
    const group = host.querySelector('[role="group"][aria-label="Favourites"]')!
    expect([...group.querySelectorAll("button:not([aria-label])")].map((b) => b.textContent)).toEqual(["New", "Old"])
    act(() => (group.querySelector("button:not([aria-label])") as HTMLButtonElement).click())
    expect(mocks.navigate).toHaveBeenCalledWith("notes", "n2")
    act(() => (group.querySelector('button[aria-label="Unfavourite"]') as HTMLButtonElement).click())
    expect(mocks.updateNote).toHaveBeenCalledWith(expect.objectContaining({ id: "n2", isFavorite: false }))
  })

  it("draws a favourite page's own icon and the page mark when it has none", () => {
    const base = { isFavorite: true, folderId: null, parentNoteId: null, order: 0, cover: null, coverCrop: null, tags: [] }
    mocks.notes = [
      { ...base, id: "n1", title: "With", modifiedAt: "2026-02-01", emoji: "\u{1F9EC}" },
      { ...base, id: "n2", title: "Without", modifiedAt: "2026-01-01", emoji: null },
    ]
    show("overview")
    const rows = host.querySelectorAll('[role="group"][aria-label="Favourites"] button:not([aria-label])')
    expect(rows[0].querySelector("[data-note-icon]")?.textContent).toBe("\u{1F9EC}")
    expect(rows[1].querySelector("[data-note-icon]")).toBeNull()
  })

  it("draws no Favourites section without a favourite", () => {
    mocks.notes = []
    show("overview")
    expect(host.querySelector('[aria-label="Favourites"]')).toBeNull()
  })

  it("leaves Study out when there are no decks or the mode is not about them", () => {
    show("overview")
    expect(button("Study")).toBeUndefined()
    mocks.decks = [{ id: "a", name: "A", dueCounts: { total: 0 }, totalCards: 1, retentionPercent: 0, lastStudied: null }]
    show("notes")
    expect(button("Study")).toBeUndefined()
  })

  it("opens the trash and the import dialog of the current mode", () => {
    show("mindmap")
    act(() => button("Trash").click())
    expect(mocks.navigate).toHaveBeenCalledWith("trash")
    act(() => button("Import").click())
    expect(mocks.openImport).toHaveBeenCalledWith("maps")
  })

  it("creates a page from the header and opens it", async () => {
    mocks.createNote.mockResolvedValue({ id: "n7" })
    show("overview")
    await act(async () => button("NewPage").click())
    expect(mocks.navigate).toHaveBeenCalledWith("notes", "n7")
  })

  it("puts the inbox in the header, right before the new page icon", () => {
    show("overview")
    const header = Array.from(host.querySelectorAll("button")).slice(0, 3).map((el) => el.getAttribute("aria-label"))
    expect(header).toEqual(["CollapseSidebar", "InboxStub", "NewPage"])
  })

  it("hides every control from the keyboard while collapsed", () => {
    show("overview", true)
    const nav = host.querySelector("nav")!
    expect(nav.hasAttribute("inert")).toBe(true)
    expect(nav.style.width).toBe("0px")
  })
})
