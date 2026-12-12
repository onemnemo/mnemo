// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { NAVIGATION_KEY } from "./navigation"
import { Sidebar } from "./Sidebar"

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  togglePalette: vi.fn(),
  tree: vi.fn(),
  createNote: vi.fn(),
  updateNote: vi.fn(),
  notes: [] as unknown[],
  maps: [] as unknown[],
  setMapFavourite: vi.fn(),
  places: { nameFor: (_note: unknown): string | undefined => undefined, hides: (_note: unknown) => false },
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
vi.mock("@/components/shell/sidebar/SidebarNewMenu", () => ({
  SidebarNewMenu: ({ mode, hidden }: { mode: string; hidden: string[] }) => (
    <button type="button" aria-label="NewStub" data-mode={mode} data-hidden={hidden.join(",")} />
  ),
}))
vi.mock("@/inbox/InboxButton", () => ({ InboxButton: () => <button type="button" aria-label="InboxStub" /> }))
vi.mock("@/notes/api", () => ({
  useCreateNote: () => ({ mutateAsync: mocks.createNote }),
  useNotesQuery: () => ({ data: mocks.notes }),
  useUpdateNoteMetadata: () => ({ mutateAsync: mocks.updateNote }),
}))
vi.mock("@/databases/places", () => ({ useDatabasePlaces: () => mocks.places }))
vi.mock("@/stores/palette", () => ({
  usePaletteStore: (select: (s: { toggle: () => void }) => unknown) => select({ toggle: mocks.togglePalette }),
}))
vi.mock("@/mindmap/api", () => ({
  useMindmapListQuery: () => ({ data: mocks.maps }),
  useSetMapFavourite: () => ({ mutate: mocks.setMapFavourite }),
}))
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
  localStorage.setItem(NAVIGATION_KEY, JSON.stringify({ layout: "list", hidden: [] }))
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  vi.clearAllMocks()
  mocks.notes = []
  mocks.maps = []
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  localStorage.removeItem(NAVIGATION_KEY)
})

describe("Sidebar", () => {
  it("starts with the compact row and collapses it to a single destination when only notes are visible", () => {
    localStorage.removeItem(NAVIGATION_KEY)
    show("overview")
    expect(tabs().map((tab) => tab.textContent?.trim())).toEqual(["ModeAll", "", "", ""])
    act(() => button("Customize").click())
    const toggle = (name: string) => document.querySelector<HTMLButtonElement>(`[role=checkbox][aria-label="${name}"]`)!
    act(() => toggle("Flashcards").click())
    expect(mocks.tree).toHaveBeenLastCalledWith(["note", "map"])
    act(() => toggle("Mindmap").click())
    expect(toggle("Notes").disabled).toBe(true)
    show("flashcards")
    expect(mocks.tree).toHaveBeenLastCalledWith("note")
    expect(button("Mindmap")).toBeUndefined()
    expect(button("Flashcards")).toBeUndefined()
    show("overview")
    const current = host.querySelectorAll('button[aria-current="page"]')
    expect(current).toHaveLength(1)
    expect(current[0].textContent).toContain("ModeHome")
    expect(JSON.parse(localStorage.getItem(NAVIGATION_KEY)!)).toEqual({ layout: "compact", hidden: ["decks", "maps"] })
  })

  it("previews the chosen layout in the sidebar while its controls stay open", () => {
    localStorage.removeItem(NAVIGATION_KEY)
    show("notes")
    act(() => button("Customize").click())
    const panel = document.querySelector('[role="dialog"][aria-label="Customize"]')!
    const layouts = panel.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    act(() => layouts[1].click())
    expect(selected()).toBe("Notes")
    expect(layouts[1].getAttribute("aria-checked")).toBe("true")
    act(() => layouts[0].click())
    expect(selected()).toBe("ModeNotes")
    expect(JSON.parse(localStorage.getItem(NAVIGATION_KEY)!).layout).toBe("compact")
    act(() => layouts[2].click())
    expect(button("ModesLabel, Notes").getAttribute("aria-haspopup")).toBe("menu")
    expect(panel.isConnected).toBe(true)
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it("restores the compact row and moves its only visible label past hidden modules", () => {
    localStorage.setItem(NAVIGATION_KEY, JSON.stringify({ layout: "compact", hidden: ["decks"] }))
    show("notes")
    expect(host.querySelector('[role="radiogroup"]')?.getAttribute("aria-orientation")).toBe("horizontal")
    expect(tabs().map((tab) => tab.getAttribute("aria-label"))).toEqual(["ModeAll", "ModeNotes", "ModeMaps"])
    expect(tabs().map((tab) => tab.textContent?.trim())).toEqual(["", "ModeNotes", ""])
    act(() => {
      tabs()[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }))
    })
    expect(tabs().map((tab) => tab.textContent?.trim())).toEqual(["", "", "ModeMaps"])
    expect(document.activeElement).toBe(tabs()[2])
    expect(mocks.tree).toHaveBeenLastCalledWith("map")
    expect(mocks.navigate).toHaveBeenCalledWith("mindmap")
  })

  it("tells the new menu the mode and the hidden modules", () => {
    localStorage.setItem(NAVIGATION_KEY, JSON.stringify({ hidden: ["notes"] }))
    show("flashcards")
    expect(button("NewStub").dataset.mode).toBe("decks")
    expect(button("NewStub").dataset.hidden).toBe("notes")
    expect(mocks.tree).toHaveBeenLastCalledWith("deck")
  })

  it("recovers from invalid preferences without hiding every module", () => {
    localStorage.setItem(NAVIGATION_KEY, JSON.stringify({ hidden: ["notes", "maps", "decks"] }))
    show("overview")
    expect(mocks.tree).toHaveBeenLastCalledWith("all")
  })

  it("keeps the combined library when opening a page after choosing all items", () => {
    show("notes")
    act(() => button("AllItems").click())
    show("overview")
    show("mindmap")
    expect(mocks.tree).toHaveBeenLastCalledWith("all")
  })

  it("lists the four modes and filters the tree by the one the route belongs to", () => {
    show("notes")
    expect(tabs().map((tab) => tab.getAttribute("aria-label"))).toEqual(["AllItems", "Notes", "Flashcards", "Mindmap"])
    expect(selected()).toBe("Notes")
    expect(host.querySelector('[data-testid="tree"]')!.textContent).toBe("note")
  })

  it("shows the whole tree on Home", () => {
    show("overview")
    expect(selected()).toBe("AllItems")
    expect(host.querySelector('[data-testid="tree"]')!.textContent).toBe("all")
  })

  it("opens the module page and filters when a mode is chosen", () => {
    show("overview")
    act(() => button("Mindmap").click())
    expect(mocks.navigate).toHaveBeenCalledWith("mindmap")
    expect(host.querySelector('[data-testid="tree"]')!.textContent).toBe("map")
    act(() => button("Flashcards").click())
    expect(mocks.navigate).toHaveBeenLastCalledWith("flashcards")
  })

  it("keeps the mode on a page that belongs to none", () => {
    show("notes")
    show("trash")
    expect(selected()).toBe("Notes")
  })

  it("is a radio group with one tab stop that moves with the arrows, Home and End", () => {
    show("overview")
    expect(host.querySelector('[role="radiogroup"]')).not.toBeNull()
    act(() => {
      tabs()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }))
    })
    expect(selected()).toBe("Mindmap")
    expect(mocks.navigate).toHaveBeenLastCalledWith("mindmap")
    act(() => {
      tabs()[3].dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }))
    })
    expect(selected()).toBe("AllItems")
    expect(mocks.navigate).toHaveBeenLastCalledWith("overview")
  })

  it("is one tab stop and moves with the arrow keys", () => {
    show("overview")
    expect(tabs().map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1])
    act(() => {
      tabs()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }))
    })
    expect(selected()).toBe("Notes")
    expect(document.activeElement).toBe(tabs()[1])
    act(() => {
      tabs()[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }))
    })
    act(() => {
      tabs()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }))
    })
    expect(selected()).toBe("Mindmap")
  })

  it("opens the command palette from the search row", () => {
    show("overview")
    expect(document.querySelectorAll("kbd")).toHaveLength(2)
    act(() => button("SearchLabel").click())
    expect(mocks.togglePalette).toHaveBeenCalledOnce()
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

  it("lists favourite maps with the pages by edit time and unstars one", () => {
    mocks.notes = [
      { id: "n1", title: "Page", isFavorite: true, modifiedAt: "2026-01-01", folderId: null, parentNoteId: null, order: 0, emoji: null, cover: null, coverCrop: null, tags: [] },
    ]
    mocks.maps = [
      { id: "m1", title: "Map", isFavorite: true, modifiedAt: "2026-02-01" },
      { id: "m2", title: "Plain map", modifiedAt: "2026-03-01" },
    ]
    show("overview")
    const group = host.querySelector('[role="group"][aria-label="Favourites"]')!
    expect([...group.querySelectorAll("button:not([aria-label])")].map((b) => b.textContent)).toEqual(["Map", "Page"])
    act(() => (group.querySelector("button:not([aria-label])") as HTMLButtonElement).click())
    expect(mocks.navigate).toHaveBeenCalledWith("mindmap", "m1")
    act(() => (group.querySelector('button[aria-label="Unfavourite"]') as HTMLButtonElement).click())
    expect(mocks.setMapFavourite).toHaveBeenCalledWith({ id: "m1", isFavorite: false })
  })

  it("keeps favourite maps when notes are hidden", () => {
    localStorage.setItem(NAVIGATION_KEY, JSON.stringify({ hidden: ["notes"] }))
    mocks.notes = [
      { id: "n1", title: "Page", isFavorite: true, modifiedAt: "2026-01-01", folderId: null, parentNoteId: null, order: 0, emoji: null, cover: null, coverCrop: null, tags: [] },
    ]
    mocks.maps = [{ id: "m1", title: "Map", isFavorite: true, modifiedAt: "2026-02-01" }]
    show("mindmap")
    const group = host.querySelector('[role="group"][aria-label="Favourites"]')!
    expect([...group.querySelectorAll("button:not([aria-label])")].map((b) => b.textContent)).toEqual(["Map"])
  })

  it("draws no Favourites section without a favourite", () => {
    mocks.notes = []
    show("overview")
    expect(host.querySelector('[aria-label="Favourites"]')).toBeNull()
  })

  it("puts the inbox in the header, right before the new menu", () => {
    show("overview")
    const header = Array.from(host.querySelectorAll("button")).slice(0, 3).map((el) => el.getAttribute("aria-label"))
    expect(header).toEqual(["CollapseSidebar", "InboxStub", "NewStub"])
  })

  it("hides every control from the keyboard while collapsed", () => {
    show("overview", true)
    const nav = host.querySelector("nav")!
    expect(nav.hasAttribute("inert")).toBe(true)
    expect(nav.style.width).toBe("0px")
  })
})
