// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Hit } from "@/search/types"
import { usePaletteStore } from "@/stores/palette"

import { CommandPalette } from "./CommandPalette"

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  hits: [] as Hit[],
  navigateTo: vi.fn(),
  openBeside: vi.fn(),
  openNoteInPeek: vi.fn(),
  openMapInPeek: vi.fn(),
  openDeckInPeek: vi.fn(),
  openPeek: vi.fn(),
}))

const STRINGS: Record<string, string> = {
  TokenCommands: "Actions",
  PlaceholderCommands: "Run an action",
  GroupNotes: "Notes",
  GroupDecks: "Decks",
  GroupMaps: "Mindmaps",
  HintOpen: "Open",
  HintNewTab: "New tab",
  OpenInNewTab: "Open in new tab",
  PeekOpenInSidePeek: "Open in side peek",
  PeekLabel: "Side peek",
  CmdStudy: "Study due cards",
  NewPage: "New page",
  NewDatabase: "New database",
  NewDeck: "New deck",
}

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => STRINGS[key] ?? key }))
vi.mock("@/app/router", () => ({ navigate: vi.fn(), navigateTo: mocks.navigateTo }))
vi.mock("@/app/tabs/store", () => ({ tabs: { openBeside: mocks.openBeside } }))
vi.mock("@/peek/store", () => ({
  openNoteInPeek: mocks.openNoteInPeek,
  openMapInPeek: mocks.openMapInPeek,
  openDeckInPeek: mocks.openDeckInPeek,
  usePeekStore: { getState: () => ({ openPeek: mocks.openPeek }) },
}))
vi.mock("@/flashcards/api", () => ({ useDecksQuery: () => ({ data: [] }) }))
vi.mock("@/search/host", () => ({ warmSearch: vi.fn(), fetchCardView: vi.fn(), searchHost: vi.fn() }))
vi.mock("@/search/useHostSearch", () => ({ useHostSearch: () => ({ answer: null, pending: false }) }))
vi.mock("@/search/useSearchPool", () => ({ useSearchPool: () => ({ hits: mocks.hits, hasDecks: true }) }))
vi.mock("@/search/recent", () => ({ readRecent: () => [], resolveRecent: () => [] }))
vi.mock("./useCommandRunner", () => ({ useCommandRunner: () => ({ due: 0, choices: () => [], run: vi.fn() }) }))
vi.mock("./PaletteFilters", () => ({ PaletteFilters: () => null }))
vi.mock("./PalettePreview", () => ({ PalettePreview: () => null }))

const note: Hit = { id: "note:n1", kind: "note", entityId: "n1", title: "Anatomy", icon: "common/file-text", href: "#/notes/n1" }
const deck: Hit = { id: "deck:d1", kind: "deck", entityId: "d1", title: "Anatomy cards", icon: "common/file-text", href: "#/flashcards/d1" }

let container: HTMLElement
let root: Root

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
  mocks.hits = [note, deck]
  vi.clearAllMocks()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  usePaletteStore.setState({ open: true, mode: "search", tag: null })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function mount(): Promise<void> {
  await act(async () => root.render(<CommandPalette />))
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5))
  })
}

const input = () => document.querySelector<HTMLInputElement>('input[role="combobox"]')!

async function type(value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  await act(async () => {
    setter.call(input(), value)
    input().dispatchEvent(new Event("input", { bubbles: true }))
  })
}

async function press(key: string, init: KeyboardEventInit = {}): Promise<void> {
  await act(async () => {
    input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }))
  })
}

const rowOf = (title: string) => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((row) => row.textContent?.includes(title))!

async function rightClick(row: HTMLElement): Promise<void> {
  await act(async () => {
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 2 }))
  })
}

const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => item.textContent)

describe("creating from a search", () => {
  const labels = () => [...document.querySelectorAll('[role="option"]')].map((row) => row.textContent)

  it("suggests a new database beside the other types", async () => {
    await mount()
    expect(labels()).toEqual(expect.arrayContaining(["New page", "New database", "New deck"].map((name) => expect.stringContaining(name))))
  })

  it("lists the create command under the results that match the same word", async () => {
    mocks.hits = [{ ...note, title: "Database notes" }]
    await mount()
    await type("database")
    expect(labels()).toEqual([expect.stringContaining("Database notes"), expect.stringContaining("New database")])
  })
})

describe("a result that arrives after the create row", () => {
  it("takes the highlight, so Return opens it", async () => {
    mocks.hits = []
    await mount()
    await type("database")
    expect(rowOf("New database").getAttribute("aria-selected")).toBe("true")
    mocks.hits = [{ ...note, title: "Database notes" }]
    // Any store change draws the palette again, now with the list that has loaded.
    await act(async () => usePaletteStore.setState({ tag: "" }))
    await press("Enter")
    expect(mocks.navigateTo).toHaveBeenCalledWith("#/notes/n1")
  })
})

describe("the palette's open keys", () => {
  it("opens the highlighted page in a new tab on Ctrl+Enter", async () => {
    await mount()
    await type("anat")
    await press("Enter", { ctrlKey: true })
    expect(mocks.openBeside).toHaveBeenCalledWith("notes/n1")
    expect(mocks.openNoteInPeek).not.toHaveBeenCalled()
    expect(usePaletteStore.getState().open).toBe(false)
  })

  it("opens a deck in a new tab on Cmd+Enter", async () => {
    await mount()
    await type("anat")
    await press("ArrowDown")
    await press("Enter", { metaKey: true })
    expect(mocks.openBeside).toHaveBeenCalledWith("flashcards/d1")
  })

  it("opens the side peek on Shift+Enter", async () => {
    await mount()
    await type("anat")
    await press("Enter", { shiftKey: true })
    expect(mocks.openNoteInPeek).toHaveBeenCalledWith("n1")
    expect(mocks.openBeside).not.toHaveBeenCalled()
  })

  it("opens a map in the side peek on Shift+Enter", async () => {
    mocks.hits = [{ id: "map:m1", kind: "map", entityId: "m1", title: "Memory map", icon: "common/sitemap", href: "#/mindmap/m1" }]
    await mount()
    await type("memory")
    await press("Enter", { shiftKey: true })
    expect(mocks.openMapInPeek).toHaveBeenCalledWith("m1")
    expect(mocks.navigateTo).not.toHaveBeenCalled()
  })

  it("opens a deck in the side peek on Shift+Enter", async () => {
    await mount()
    await type("anat")
    await press("ArrowDown")
    await press("Enter", { shiftKey: true })
    expect(mocks.openDeckInPeek).toHaveBeenCalledWith("d1")
    expect(mocks.navigateTo).not.toHaveBeenCalled()
    expect(mocks.openNoteInPeek).not.toHaveBeenCalled()
  })

  it("ignores Enter while an IME composition is active", async () => {
    await mount()
    await type("anat")
    await press("Enter", { isComposing: true })
    await press("Enter", { ctrlKey: true, isComposing: true })
    await press("Enter", { shiftKey: true, isComposing: true })
    expect(mocks.navigateTo).not.toHaveBeenCalled()
    expect(mocks.openBeside).not.toHaveBeenCalled()
    expect(mocks.openNoteInPeek).not.toHaveBeenCalled()
    expect(usePaletteStore.getState().open).toBe(true)
  })

  it("opens a go-to row in place on Ctrl+Enter", async () => {
    mocks.hits = [{ id: "route:tags", kind: "route", entityId: "tags", title: "Tagsview", href: "#/tags" }]
    await mount()
    await type("tagsv")
    await press("Enter", { ctrlKey: true })
    expect(mocks.navigateTo).toHaveBeenCalledWith("#/tags")
    expect(mocks.openBeside).not.toHaveBeenCalled()
  })

  it("shows both keys in the footer", async () => {
    await mount()
    await type("anat")
    const footer = document.querySelector("footer")!.textContent!
    expect(footer).toContain("New tab")
    expect(footer).toContain("Side peek")
    expect(footer).toContain("⇧ ↵")
  })
})

describe("the row menu", () => {
  it("offers open, new tab and side peek on a page", async () => {
    await mount()
    await type("anat")
    await rightClick(rowOf("Anatomy"))
    expect(menuItems()).toEqual(["Open", "Open in new tab", "Open in side peek"])
    expect(usePaletteStore.getState().open).toBe(true)
  })

  it("offers the peek item on a deck", async () => {
    await mount()
    await type("anat")
    await rightClick(rowOf("Anatomy cards"))
    expect(menuItems()).toEqual(["Open", "Open in new tab", "Open in side peek"])
  })

  it("closes the palette when an item is chosen", async () => {
    await mount()
    await type("anat")
    await rightClick(rowOf("Anatomy"))
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent === "Open in new tab")!
    await act(async () => {
      item.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0 }))
      item.click()
    })
    expect(mocks.openBeside).toHaveBeenCalledWith("notes/n1")
    expect(usePaletteStore.getState().open).toBe(false)
  })

  it("closes only the menu on Escape", async () => {
    await mount()
    await type("anat")
    await rightClick(rowOf("Anatomy"))
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!
    await act(async () => {
      menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
    })
    expect(menuItems()).toEqual([])
    expect(usePaletteStore.getState().open).toBe(true)
  })

  it("puts focus back in the field after Escape closes the menu, so a second Escape closes the palette", async () => {
    await mount()
    await type("anat")
    await rightClick(rowOf("Anatomy"))
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!
    await act(async () => {
      menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(document.activeElement).toBe(input())
    await press("Escape")
    expect(usePaletteStore.getState().open).toBe(false)
  })

  it("closes only the menu when the scrim is pressed while it is open", async () => {
    await mount()
    await type("anat")
    await rightClick(rowOf("Anatomy"))
    const scrim = document.querySelector<HTMLElement>(".bg-scrim")!
    await act(async () => {
      scrim.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }))
      document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }))
      scrim.click()
    })
    expect(usePaletteStore.getState().open).toBe(true)
    await act(async () => scrim.click())
    expect(usePaletteStore.getState().open).toBe(false)
  })

  it("gives action rows no menu", async () => {
    await mount()
    await rightClick(rowOf("Study due cards"))
    expect(menuItems()).toEqual([])
  })
})

describe("the actions mode", () => {
  it("is called Actions, in the token and the placeholder", async () => {
    usePaletteStore.setState({ open: true, mode: "commands" })
    await mount()
    expect(document.body.textContent).toContain("Actions")
    expect(input().placeholder).toBe("Run an action")
  })
})

describe("the tag filter", () => {
  const algebra: Hit = { ...note, id: "note:n2", entityId: "n2", title: "Algebra", tags: ["maths", "exam"], href: "#/notes/n2" }
  const tagged = (): Hit[] => [algebra, { ...note, tags: ["biology"] }, { ...deck, tags: ["cards"] }]
  const chip = () => document.querySelector<HTMLButtonElement>('button[aria-label="TagFilterRemoveFormat"]')
  const titles = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].map((row) => row.textContent ?? "")

  it("opens on the pages with the tag and shows their other tags", async () => {
    mocks.hits = tagged()
    usePaletteStore.setState({ open: true, mode: "search", tag: "maths" })
    await mount()
    expect(chip()).not.toBeNull()
    expect(input().placeholder).toContain("SearchInPages")
    const rows = titles()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toContain("Algebra")
    expect(rows[0]).toContain("exam")
  })

  it("is cleared by Backspace in an empty field", async () => {
    mocks.hits = tagged()
    usePaletteStore.setState({ open: true, mode: "search", tag: "maths" })
    await mount()
    await press("Backspace")
    expect(chip()).toBeNull()
  })

  it("is set by choosing a tag in the tag list, and a tag only decks carry is searched as text", async () => {
    mocks.hits = tagged()
    await mount()
    await type("#")
    const cards = [...document.querySelectorAll<HTMLElement>('[role="option"]')].findIndex((row) => row.textContent?.includes("cards"))
    const maths = [...document.querySelectorAll<HTMLElement>('[role="option"]')].findIndex((row) => row.textContent?.includes("maths"))
    expect(cards).toBeGreaterThanOrEqual(0)
    for (let i = 0; i < cards; i += 1) await press("ArrowDown")
    await press("Enter")
    expect(chip()).toBeNull()
    expect(input().value).toBe("cards")

    await type("")
    await type("#")
    for (let i = 0; i < maths; i += 1) await press("ArrowDown")
    await press("Enter")
    expect(chip()).not.toBeNull()
    expect(input().value).toBe("")
  })
})
