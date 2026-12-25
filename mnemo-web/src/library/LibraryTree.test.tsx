// @vitest-environment jsdom

import { act, createRef, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useDropZone } from "./drop-zone"
import { LibraryTree } from "./LibraryTree"
import type { LibraryFilter, LibraryFolder, LibraryItem } from "./types"

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  hash: "#/overview",
  data: { folders: [], items: [], loading: false, failed: false, retry: vi.fn() } as unknown,
  deleteFolder: vi.fn(),
  createFolder: vi.fn(),
  confirm: vi.fn(),
  undo: vi.fn(),
  prompt: vi.fn(),
  createDeck: vi.fn(),
  createMap: vi.fn(),
  importInto: vi.fn(),
  exportFrom: vi.fn(),
  peekDeck: vi.fn(),
  peekMap: vi.fn(),
  deleteNote: vi.fn(),
  deleteDeck: vi.fn(),
  deleteMap: vi.fn(),
  move: vi.fn(),
  importDropped: vi.fn(),
  createChild: vi.fn(),
}))

vi.mock("./api", () => ({
  useLibraryData: () => mocks.data,
  useCreateLibraryFolder: () => ({ mutateAsync: mocks.createFolder }),
  useDeleteLibraryFolder: () => ({ mutateAsync: mocks.deleteFolder }),
  useRenameLibraryFolder: () => ({ mutateAsync: vi.fn() }),
  useApplyLibraryMove: () => ({ isPending: false, mutate: mocks.move }),
}))
vi.mock("@/app/router", () => ({ navigate: mocks.navigate, useHashRoute: () => mocks.hash }))
vi.mock("@/i18n/useT", () => ({ useT: () => (ns: string, key: string, params?: Record<string, string | number>) => `${ns}.${key}${params ? JSON.stringify(params) : ""}` }))
vi.mock("@/i18n/plural", () => ({ tPlural: (_t: unknown, _ns: string, base: string, count: number) => `${count} ${base}` }))
vi.mock("@/trash/undo", () => ({ useUndoDelete: () => mocks.undo }))
vi.mock("@/stores/dialog", () => ({ dialog: { confirm: mocks.confirm, prompt: mocks.prompt } }))
vi.mock("@/notes/api", () => ({
  readNoteSummary: vi.fn(),
  createChildNote: mocks.createChild,
  useNotesQuery: () => ({ data: [] }),
  useCreateNote: () => ({ mutateAsync: vi.fn() }),
  useDeleteNote: () => ({ mutateAsync: mocks.deleteNote }),
  useDuplicateNote: () => ({ mutateAsync: vi.fn() }),
  useUpdateNoteMetadata: () => ({ mutateAsync: vi.fn() }),
  useRenameNote: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock("@/notes/transfer/store", () => ({ useNoteTransfer: (select: (s: { open: unknown }) => unknown) => select({ open: vi.fn() }) }))
vi.mock("@/mindmap/transfer/store", () => ({ useMindmapTransfer: (select: (s: { open: unknown }) => unknown) => select({ open: vi.fn() }) }))
vi.mock("@/flashcards/api", () => ({ useDecksQuery: () => ({ data: [] }), useCreateDeck: () => ({ mutateAsync: mocks.createDeck }), useDeleteDeck: () => ({ mutateAsync: mocks.deleteDeck }) }))
vi.mock("@/mindmap/api", () => ({ useCreateMindmap: () => ({ mutateAsync: mocks.createMap }), useDeleteMindmap: () => ({ mutateAsync: mocks.deleteMap }), useMapFavourite: () => ({ favourite: false, toggle: vi.fn() }) }))
vi.mock("./transfer", () => ({ importIntoFolder: mocks.importInto, exportFolderOf: mocks.exportFrom, importDropped: mocks.importDropped }))
vi.mock("@/flashcards/library/components/useDeckMenuEntries", () => ({ useDeckMenuEntries: () => [] }))
vi.mock("@/mindmap/library/useLibraryActions", () => ({ useLibraryActions: () => ({}) }))
vi.mock("@/peek/store", () => ({
  openNoteInPeek: vi.fn(),
  openDeckInPeek: mocks.peekDeck,
  openMapInPeek: mocks.peekMap,
}))
vi.mock("./expansion-memory", () => ({
  readCollapsedFolders: () => new Set<string>(),
  rememberCollapsedFolders: () => {},
  pruneCollapsedFolders: (ids: ReadonlySet<string>) => ids,
  readExpandedNotes: () => new Set<string>(),
  rememberExpandedNotes: () => {},
  pruneExpandedNotes: (ids: ReadonlySet<string>) => ids,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const folder = (id: string, name: string, order = 0, parentId: string | null = null): LibraryFolder => ({ id, name, parentId, order })
const item = (id: string, kind: LibraryItem["kind"], title: string, folderId: string | null = null): LibraryItem => ({
  id,
  kind,
  title,
  folderId,
  order: 0,
  parentNoteId: null,
})

let host: HTMLDivElement
let root: Root

const scroller = createRef<HTMLDivElement>()

function show(filter: LibraryFilter) {
  act(() => {
    root.render(
      <StrictMode>
        <div ref={scroller}>
          <LibraryTree filter={filter} scrollRef={scroller} fileAreaRef={scroller} />
        </div>
      </StrictMode>,
    )
  })
}

function setData(folders: LibraryFolder[], items: LibraryItem[], over: Record<string, unknown> = {}) {
  mocks.data = { folders, items, loading: false, failed: false, retry: vi.fn(), ...over }
}

const labels = () => Array.from(host.querySelectorAll('[role="treeitem"]'), (row) => row.querySelector("span.truncate")?.textContent)
const row = (key: string) => host.querySelector<HTMLElement>(`[data-tree-key="${key}"]`)

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  mocks.hash = "#/overview"
  vi.clearAllMocks()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe("LibraryTree", () => {
  const folders = [folder("bio", "Biology"), folder("art", "Art", 1)]
  const items = [
    item("n1", "note", "Cells", "bio"),
    item("d1", "deck", "Genes", "bio"),
    item("m1", "map", "Organelles", "bio"),
    item("d2", "deck", "Colours", "art"),
  ]

  it("lists folders, then pages, decks and maps", () => {
    setData(folders, items)
    show("all")
    expect(labels()).toEqual(["Biology", "Cells", "Genes", "Organelles", "Art", "Colours"])
  })

  it("shows a note's own icon, the page mark without one, and never an icon on a deck or map", () => {
    setData(folders, [
      { ...item("n1", "note", "Cells", "bio"), icon: "\u{1F9EC}" },
      item("n2", "note", "Plain", "bio"),
      { ...item("d1", "deck", "Genes", "bio"), icon: "\u{1F9EC}" },
      { ...item("m1", "map", "Organelles", "bio"), icon: "\u{1F9EC}" },
    ])
    show("all")
    expect(row("note:n1")!.querySelector("[data-note-icon]")?.textContent).toBe("\u{1F9EC}")
    expect(row("note:n2")!.querySelector("[data-note-icon]")).toBeNull()
    expect(row("deck:d1")!.querySelector("[data-note-icon]")).toBeNull()
    expect(row("map:m1")!.querySelector("[data-note-icon]")).toBeNull()
  })

  it("filters to one kind and hides the folder that holds only other kinds", () => {
    setData(folders, items)
    show("map")
    expect(labels()).toEqual(["Biology", "Organelles"])
  })

  it("opens each kind on its own route", () => {
    setData(folders, items)
    show("all")
    act(() => row("note:n1")!.click())
    act(() => row("deck:d1")!.click())
    act(() => row("map:m1")!.click())
    expect(mocks.navigate.mock.calls).toEqual([["notes", "n1"], ["flashcard-deck", "d1"], ["mindmap", "m1"]])
  })

  it("opens a deck or a map in the side peek on an Alt click", () => {
    setData(folders, items)
    show("all")
    const altClick = (key: string) =>
      act(() => {
        row(key)!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, altKey: true }))
      })
    altClick("deck:d1")
    altClick("map:m1")
    expect(mocks.peekDeck).toHaveBeenCalledWith("d1")
    expect(mocks.peekMap).toHaveBeenCalledWith("m1")
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it("marks the open item as selected", () => {
    mocks.hash = "#/flashcard-deck/d1"
    setData(folders, items)
    show("all")
    expect(row("deck:d1")!.getAttribute("aria-selected")).toBe("true")
    expect(row("note:n1")!.getAttribute("aria-selected")).toBe("false")
  })

  it("folds a folder with its click", () => {
    setData(folders, items)
    show("all")
    act(() => row("folder:bio")!.click())
    expect(labels()).toEqual(["Biology", "Art", "Colours"])
  })

  async function deleteFolderFromMenu(key: string) {
    const target = row(key)!
    act(() => {
      target.focus()
      target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })
    const entry = Array.from(document.querySelectorAll("[role='menuitem']")).find(
      (el) => el.textContent?.trim() === "Library.DeleteFolder",
    ) as HTMLElement
    await act(async () => {
      entry.click()
    })
  }

  it("deletes a folder at once when the tree shows everything it holds", async () => {
    setData(folders, items)
    mocks.deleteFolder.mockResolvedValue({ batchId: "b", entries: [] })
    show("all")
    await deleteFolderFromMenu("folder:art")
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(mocks.deleteFolder).toHaveBeenCalledWith("art")
  })

  it("asks first and names the kinds a filter hides", async () => {
    setData(folders, items)
    mocks.confirm.mockResolvedValue(false)
    show("note")
    await deleteFolderFromMenu("folder:bio")
    expect(mocks.confirm).toHaveBeenCalledOnce()
    const message = mocks.confirm.mock.calls[0][0].message as string
    expect(message).toContain("Biology")
    expect(message).toContain("1 Decks")
    expect(message).toContain("1 Maps")
    expect(mocks.deleteFolder).not.toHaveBeenCalled()
  })

  it("deletes after the question is confirmed", async () => {
    setData(folders, items)
    mocks.confirm.mockResolvedValue(true)
    mocks.deleteFolder.mockResolvedValue({ batchId: "b", entries: [] })
    show("note")
    await deleteFolderFromMenu("folder:bio")
    expect(mocks.deleteFolder).toHaveBeenCalledWith("bio")
  })

  describe("selecting several rows", () => {
    const picked = () =>
      Array.from(host.querySelectorAll<HTMLElement>('[aria-selected="true"]'), (element) => element.dataset.treeKey)
    const click = (key: string, init: MouseEventInit = {}) =>
      act(() => {
        row(key)!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }))
      })
    const press = async (key: string, pressed: string, init: KeyboardEventInit = {}) =>
      act(async () => {
        row(key)!.dispatchEvent(new KeyboardEvent("keydown", { key: pressed, bubbles: true, cancelable: true, ...init }))
      })

    beforeEach(() => {
      setData(folders, items)
      mocks.deleteNote.mockResolvedValue({ batchId: "n", entries: [] })
      mocks.deleteDeck.mockResolvedValue({ batchId: "d", entries: [] })
      mocks.deleteFolder.mockResolvedValue({ batchId: "f", entries: [] })
    })

    it("adds and removes a row with Ctrl and opens nothing", () => {
      show("all")
      click("note:n1", { ctrlKey: true })
      click("deck:d2", { ctrlKey: true })
      expect(picked()).toEqual(["note:n1", "deck:d2"])
      click("note:n1", { ctrlKey: true })
      expect(picked()).toEqual(["deck:d2"])
      expect(mocks.navigate).not.toHaveBeenCalled()
    })

    it("selects a range with Shift and clears it with Escape or a plain click", () => {
      show("all")
      click("note:n1")
      click("map:m1", { shiftKey: true })
      expect(picked()).toEqual(["note:n1", "deck:d1", "map:m1"])
      act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })))
      expect(picked()).toEqual([])
      click("map:m1", { shiftKey: true })
      click("deck:d2")
      expect(picked()).toEqual([])
      expect(mocks.navigate).toHaveBeenLastCalledWith("flashcard-deck", "d2")
    })

    it("grows the selection with Shift and the arrow keys", async () => {
      show("all")
      act(() => row("note:n1")!.focus())
      await press("note:n1", "ArrowDown", { shiftKey: true })
      await press("deck:d1", "ArrowDown", { shiftKey: true })
      expect(picked()).toEqual(["note:n1", "deck:d1", "map:m1"])
      await press("map:m1", "ArrowUp", { shiftKey: true })
      expect(picked()).toEqual(["note:n1", "deck:d1"])
    })

    it("moves the selection to the trash with Delete and offers one undo", async () => {
      show("all")
      click("note:n1", { ctrlKey: true })
      click("deck:d1", { ctrlKey: true })
      click("folder:art", { ctrlKey: true })
      click("deck:d2", { ctrlKey: true })
      await press("deck:d2", "Delete")
      expect(mocks.deleteNote).toHaveBeenCalledWith("n1")
      expect(mocks.deleteDeck.mock.calls).toEqual([["d1"]])
      expect(mocks.deleteFolder).toHaveBeenCalledWith("art")
      expect(mocks.undo).toHaveBeenCalledOnce()
      expect(mocks.undo.mock.calls[0][0]).toHaveLength(3)
      expect(picked()).toEqual([])
    })

    it("deletes once when Delete is pressed again before the first has finished", async () => {
      let finish!: (value: unknown) => void
      mocks.deleteNote.mockReturnValue(new Promise((resolve) => (finish = resolve)))
      show("all")
      click("note:n1", { ctrlKey: true })
      await press("note:n1", "Delete")
      await press("note:n1", "Delete")
      await act(async () => finish({ batchId: "n", entries: [] }))
      expect(mocks.deleteNote).toHaveBeenCalledOnce()
      expect(mocks.undo).toHaveBeenCalledOnce()
    })

    it("does nothing on Delete without a selection", async () => {
      show("all")
      await press("note:n1", "Delete")
      expect(mocks.deleteNote).not.toHaveBeenCalled()
    })

    it("keeps the undo for what was deleted before a failure", async () => {
      mocks.deleteDeck.mockRejectedValue(new Error("offline"))
      show("all")
      click("note:n1", { ctrlKey: true })
      click("deck:d1", { ctrlKey: true })
      await press("deck:d1", "Delete")
      expect(mocks.undo).toHaveBeenCalledWith([{ batchId: "n", entries: [] }])
    })

    it("swaps the row menu for the selection's own and drops the selection on another row", () => {
      show("all")
      const menu = (key: string) => {
        act(() => void row(key)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })))
        return Array.from(document.querySelectorAll("[role='menuitem']"), (el) => el.textContent)
      }
      click("note:n1", { ctrlKey: true })
      click("deck:d1", { ctrlKey: true })
      expect(menu("note:n1")).toEqual(["Library.ClearSelection", "2 MoveItemsToTrash"])
      expect(picked()).toHaveLength(2)
      menu("folder:art")
      expect(picked()).toEqual([])
    })

    it("drops rows a filter hides from the selection", async () => {
      show("all")
      click("note:n1", { ctrlKey: true })
      click("deck:d1", { ctrlKey: true })
      show("deck")
      await press("deck:d1", "Delete")
      expect(mocks.deleteNote).not.toHaveBeenCalled()
      expect(mocks.deleteDeck).toHaveBeenCalledWith("d1")
    })
  })

  describe("files dragged in from outside", () => {
    const page = new File(["x"], "page.md")
    const drag = (type: string, key: string | null, types = ["Files"]) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })
      Object.defineProperty(event, "dataTransfer", {
        value: { types, items: [{ kind: "file", getAsFile: () => page }], files: [page], dropEffect: "none" },
      })
      act(() => void (key ? row(key)! : scroller.current!).dispatchEvent(event))
      return event
    }

    it("imports into the folder under the pointer and at the top level elsewhere", () => {
      setData(folders, items)
      show("all")
      expect(drag("dragover", "note:n1").defaultPrevented).toBe(true)
      expect(useDropZone.getState()).toMatchObject({ zone: "import", over: false })
      expect(document.body.textContent).toContain("1 Files")
      drag("drop", "note:n1")
      expect(mocks.importDropped).toHaveBeenCalledWith([page], folders[0], folders, "all")
      expect(useDropZone.getState().zone).toBeNull()
      drag("dragover", null)
      expect(useDropZone.getState()).toMatchObject({ zone: "import", over: true })
      drag("drop", null)
      expect(mocks.importDropped).toHaveBeenLastCalledWith([page], null, folders, "all")
    })

    it("ignores an image dragged out of a page", () => {
      setData(folders, items)
      show("all")
      expect(drag("dragover", "note:n1", ["text/html", "Files"]).defaultPrevented).toBe(false)
      expect(useDropZone.getState().zone).toBeNull()
    })
  })

  it("shows the failure instead of an empty tree", () => {
    setData([], [], { failed: true })
    show("all")
    expect(host.querySelector('[data-testid="tree-load-failed"]')).not.toBeNull()
    expect(host.querySelector('[role="tree"]')).toBeNull()
  })

  it("says when there is nothing to show", () => {
    setData([], [])
    show("all")
    expect(host.textContent).toContain("Library.Empty")
  })

  it("creates a folder at the root", () => {
    setData([], [])
    show("all")
    const add = Array.from(host.querySelectorAll("button")).find((button) => button.textContent === "Library.NewFolder")!
    act(() => add.click())
    expect(mocks.createFolder).toHaveBeenCalledWith({ name: "Library.NewFolder", parentId: null })
  })

  it("measures a child page as a drop row even though it cannot be dragged", () => {
    const parent = item("n1", "note", "Cells", "bio")
    const child = { ...item("n2", "note", "Nucleus", "bio"), parentNoteId: "n1" }
    mocks.hash = "#/notes/n2"
    setData(folders, [parent, child])
    show("all")
    const childRow = row("note:n2")!
    expect(childRow.getAttribute("data-tree-key")).toBe("note:n2")
    expect(childRow.getAttribute("data-row-kind")).toBe("child")
  })

  it("scrolls the open item into view once", () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    mocks.hash = "#/flashcard-deck/d1"
    setData(folders, items)
    show("all")
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" })
    const calls = scroll.mock.calls.length
    show("all")
    expect(scroll.mock.calls.length).toBe(calls)
  })

  async function chooseFromFolderMenu(key: string, label: string) {
    act(() => {
      row(key)!.focus()
      row(key)!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })
    const entry = Array.from(document.querySelectorAll("[role='menuitem']")).find(
      (el) => el.textContent?.trim() === label,
    ) as HTMLElement
    expect(entry).toBeTruthy()
    await act(async () => {
      entry.click()
    })
  }

  it("offers import and export for the one kind of a filtered tree", async () => {
    setData(folders, items)
    show("deck")
    await chooseFromFolderMenu("folder:bio", "Library.ImportHere")
    expect(mocks.importInto).toHaveBeenCalledWith("deck", folders[0], folders)
    await chooseFromFolderMenu("folder:bio", "Library.Export")
    expect(mocks.exportFrom).toHaveBeenCalledWith("deck", folders[0], folders, items)
  })

  it("creates the filtered kind inside a folder, and only offers that kind", async () => {
    mocks.prompt.mockResolvedValue("Genes 2")
    mocks.createDeck.mockResolvedValue({ id: "d9" })
    setData(folders, items)
    show("deck")
    act(() => {
      row("folder:bio")!.focus()
      row("folder:bio")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })
    const names = Array.from(document.querySelectorAll("[role='menuitem']"), (el) => el.textContent?.trim())
    expect(names).toContain("Library.NewDeck")
    expect(names).not.toContain("Library.NewPage")
    expect(names).not.toContain("Library.NewMap")
    await act(async () => {
      ;(Array.from(document.querySelectorAll("[role='menuitem']")).find((el) => el.textContent?.trim() === "Library.NewDeck") as HTMLElement).click()
    })
    expect(mocks.createDeck).toHaveBeenCalledWith({ name: "Genes 2", folderId: "bio", presetId: null })
    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-deck", "d9")
  })
  it("makes a map inside a folder at once, without asking for a name", async () => {
    mocks.createMap.mockResolvedValue({ id: "m9" })
    setData(folders, items)
    show("map")
    act(() => {
      row("folder:bio")!.focus()
      row("folder:bio")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })
    await act(async () => {
      ;(Array.from(document.querySelectorAll("[role='menuitem']")).find((el) => el.textContent?.trim() === "Library.NewMap") as HTMLElement).click()
    })
    expect(mocks.prompt).not.toHaveBeenCalled()
    expect(mocks.createMap).toHaveBeenCalledWith({ title: expect.any(String), folderId: "bio" })
    expect(mocks.navigate).toHaveBeenCalledWith("mindmap", "m9")
  })

  it("opens the row menu from the more button and leaves the row unopened", () => {
    setData(folders, items)
    show("all")
    const more = row("map:m1")!.querySelector<HTMLButtonElement>('button[aria-label="Library.MoreActions"]')!
    expect(more.tabIndex).toBe(-1)
    act(() => more.click())
    expect(document.querySelector("[role='menu']")).not.toBeNull()
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it("offers a plus on folders and pages but not on decks and maps", () => {
    setData(folders, items)
    show("all")
    const plus = (key: string) => row(key)!.querySelectorAll("button").length === 2
    expect(plus("folder:bio")).toBe(true)
    expect(plus("note:n1")).toBe(true)
    expect(plus("deck:d1")).toBe(false)
    expect(plus("map:m1")).toBe(false)
  })

  it("opens the new menu from a folder's plus and creates inside the folder", async () => {
    mocks.createMap.mockResolvedValue({ id: "m9" })
    setData(folders, items)
    show("all")
    act(() => {
      row("folder:bio")!.querySelector<HTMLButtonElement>('button[aria-label="Library.New"]')!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    const menu = document.querySelector("[role='menu']")!
    expect(menu.textContent).toContain('Library.InFolder{"0":"Biology"}')
    const names = Array.from(menu.querySelectorAll("[role='menuitem']"), (el) => el.textContent)
    expect(names).toEqual(["Library.NewPage", "Library.NewDatabase", "Library.NewDeck", "Library.NewMap", "Library.NewFolder", "Sidebar.Import"])
    expect(row("folder:bio")!.getAttribute("aria-expanded")).toBe("true")
    const expanded = row("folder:bio")!.getAttribute("aria-expanded")
    await act(async () => (menu.querySelectorAll("[role='menuitem']")[3] as HTMLElement).click())
    expect(mocks.createMap).toHaveBeenCalledWith({ title: expect.any(String), folderId: "bio" })
    expect(row("folder:bio")!.getAttribute("aria-expanded")).toBe(expanded)
  })

  it("adds a page inside a page from its plus and opens it", async () => {
    mocks.createChild.mockResolvedValue("n9")
    setData(folders, items)
    show("all")
    await act(async () => row("note:n1")!.querySelector<HTMLButtonElement>('button[aria-label="Library.AddPageInside"]')!.click())
    expect(mocks.createChild).toHaveBeenCalledWith("n1")
    expect(mocks.navigate).toHaveBeenCalledWith("notes", "n9")
  })


  it("offers every kind on Home, with import and export per kind in submenus", () => {
    setData(folders, items)
    show("all")
    act(() => {
      row("folder:bio")!.focus()
      row("folder:bio")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })
    const names = Array.from(document.querySelectorAll("[role='menuitem']"), (el) => el.textContent?.trim())
    expect(names).toEqual(expect.arrayContaining(["Library.NewPage", "Library.NewDatabase", "Library.NewDeck", "Library.NewMap"]))
    expect(names.filter((name) => name?.startsWith("Library.ImportHere")).length).toBe(1)
  })

  it("offers one import for every kind on a folder in All", () => {
    setData(folders, items)
    show("all")
    act(() => {
      row("folder:bio")!.focus()
      row("folder:bio")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })
    const names = Array.from(document.querySelectorAll("[role='menuitem']"), (el) => el.textContent?.trim())
    expect(names.filter((name) => name === "Library.ImportHere")).toHaveLength(1)
    expect(names.some((name) => name?.includes("Csv"))).toBe(false)
  })

  describe("long libraries", () => {
    const many = Array.from({ length: 5000 }, (_, i) => item(`p${i}`, "note", `Page ${i}`))

    it("draws only the rows near the viewport and keeps the full height", () => {
      setData([], many)
      show("all")
      const drawn = host.querySelectorAll('[role="treeitem"]').length
      expect(drawn).toBeGreaterThan(0)
      expect(drawn).toBeLessThan(100)
      const list = host.querySelector<HTMLElement>('[role="tree"] > div')!
      const padded = parseFloat(list.style.paddingTop || "0") + parseFloat(list.style.paddingBottom || "0")
      expect(padded + drawn * 31).toBe(5000 * 31)
    })

    it("draws the rows at the scroll position", async () => {
      setData([], many)
      show("all")
      const view = scroller.current!
      const list = host.querySelector<HTMLElement>('[role="tree"] > div')!
      Object.defineProperty(view, "clientHeight", { configurable: true, value: 600 })
      let scrolled = 0
      Object.defineProperty(view, "scrollTop", { configurable: true, get: () => scrolled, set: (value: number) => (scrolled = value) })
      // jsdom has no layout so the list moves up by what the view scrolled.
      list.getBoundingClientRect = () => ({ top: -view.scrollTop, left: 0, width: 200, height: 0, right: 200, bottom: 0, x: 0, y: -view.scrollTop, toJSON: () => ({}) })
      await act(async () => {
        view.scrollTop = 31 * 2000
        view.dispatchEvent(new Event("scroll"))
        await new Promise((resolve) => requestAnimationFrame(resolve))
      })
      const sorted = [...many].sort((a, b) => new Intl.Collator(undefined, { sensitivity: "base" }).compare(a.title, b.title))
      expect(row(`note:${sorted[2000].id}`)).not.toBeNull()
      expect(row(`note:${sorted[0].id}`)).toBeNull()
    })

    it("lets the tree take the tab stop while the open row is not drawn", () => {
      mocks.hash = "#/notes/p4000"
      setData([], many)
      show("all")
      expect(row("note:p4000")).toBeNull()
      expect(host.querySelector<HTMLElement>('[role="tree"]')!.tabIndex).toBe(0)
    })
  })
})

describe("LibraryTree with a long list", () => {
  const many = Array.from({ length: 300 }, (_, index) => item(`p${index}`, "note", `Page ${String(index).padStart(4, "0")}`))

  function scrollTo(top: number) {
    const view = scroller.current!
    Object.defineProperty(view, "scrollTop", { configurable: true, value: top })
    // jsdom has no layout so the list moves up by what the view scrolled.
    host.querySelector<HTMLElement>('[role="tree"] > div')!.getBoundingClientRect = () =>
      ({ top: -top, left: 0, width: 200, height: 0, right: 200, bottom: 0, x: 0, y: -top, toJSON: () => ({}) })
    act(() => {
      view.dispatchEvent(new Event("scroll"))
    })
  }

  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (run: () => void) => (run(), 1))
  })
  afterEach(() => vi.unstubAllGlobals())

  it("sets each drawn row's place among all its siblings", () => {
    setData([], many)
    show("all")
    scrollTo(31 * 150)
    const drawn = host.querySelector<HTMLElement>('[data-tree-key="note:p150"]')!
    expect(drawn.getAttribute("aria-posinset")).toBe("151")
    expect(drawn.getAttribute("aria-setsize")).toBe("300")
  })

  it("keeps the row being renamed drawn when it scrolls out of the window", async () => {
    setData([], many)
    show("all")
    act(() => {
      row("note:p2")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
    })
    expect(host.querySelector("input")).not.toBeNull()
    scrollTo(31 * 250)
    expect(row("note:p250")).not.toBeNull()
    expect(host.querySelector("input")).not.toBeNull()
  })

  it("draws a renamed early row on its own after a long scroll", () => {
    setData([], many)
    show("all")
    act(() => {
      row("note:p2")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
    })
    scrollTo(31 * 290)
    expect(row("note:p2")).not.toBeNull()
    expect(host.querySelector("input")).not.toBeNull()
    expect(host.querySelectorAll('[role="treeitem"]').length).toBeLessThan(60)
    const list = host.querySelector<HTMLElement>('[role="tree"] > div')!
    const spacers = Array.from(list.children).filter((el) => !(el as HTMLElement).dataset.treeKey) as HTMLElement[]
    const height = parseFloat(list.style.paddingTop) + parseFloat(list.style.paddingBottom) + spacers.reduce((sum, el) => sum + parseFloat(el.style.height), 0)
    const children = list.children.length
    expect(height + (children - spacers.length) * 30 + (children - 1)).toBe(300 * 31 - 1)
  })

  it("leaves out database rows and marks their host note while one is open", () => {
    const row1 = { ...item("r1", "note", "Dune", "bio"), parentNoteId: "n1", databaseId: "db" }
    setData([folder("bio", "Biology")], [item("n1", "note", "Cells", "bio"), row1])
    mocks.hash = "#/notes/r1"
    show("all")
    expect(labels()).not.toContain("Dune")
    expect(row("note:n1")?.getAttribute("aria-expanded")).toBeNull()
    expect(row("note:n1")?.getAttribute("aria-selected") ?? row("note:n1")?.getAttribute("aria-current")).toMatch(/true|page/)
  })
})
