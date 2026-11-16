// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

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
}))

vi.mock("./api", () => ({
  useLibraryData: () => mocks.data,
  useCreateLibraryFolder: () => ({ mutateAsync: mocks.createFolder }),
  useDeleteLibraryFolder: () => ({ mutateAsync: mocks.deleteFolder }),
  useRenameLibraryFolder: () => ({ mutateAsync: vi.fn() }),
  useApplyLibraryMove: () => ({ isPending: false, mutate: vi.fn() }),
}))
vi.mock("@/app/router", () => ({ navigate: mocks.navigate, useHashRoute: () => mocks.hash }))
vi.mock("@/i18n/useT", () => ({ useT: () => (ns: string, key: string, params?: Record<string, string | number>) => `${ns}.${key}${params ? JSON.stringify(params) : ""}` }))
vi.mock("@/i18n/plural", () => ({ tPlural: (_t: unknown, _ns: string, keys: { one: string }, count: number) => `${count} ${keys.one}` }))
vi.mock("@/trash/undo", () => ({ useUndoDelete: () => mocks.undo }))
vi.mock("@/stores/dialog", () => ({ dialog: { confirm: mocks.confirm, prompt: vi.fn() } }))
vi.mock("@/notes/api", () => ({
  readNoteSummary: vi.fn(),
  useCreateNote: () => ({ mutateAsync: vi.fn() }),
  useDeleteNote: () => ({ mutateAsync: vi.fn() }),
  useDuplicateNote: () => ({ mutateAsync: vi.fn() }),
  useUpdateNoteMetadata: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock("@/notes/transfer/store", () => ({ useNoteTransfer: (select: (s: { open: unknown }) => unknown) => select({ open: vi.fn() }) }))
vi.mock("@/mindmap/transfer/store", () => ({ useMindmapTransfer: (select: (s: { open: unknown }) => unknown) => select({ open: vi.fn() }) }))
vi.mock("@/flashcards/api", () => ({ useDecksQuery: () => ({ data: [] }) }))
vi.mock("@/flashcards/library/components/useDeckMenuEntries", () => ({ useDeckMenuEntries: () => [] }))
vi.mock("@/mindmap/library/useLibraryActions", () => ({ useLibraryActions: () => ({}) }))
vi.mock("@/peek/store", () => ({ openNoteInPeek: vi.fn() }))
vi.mock("@/notes/workspace/session", () => ({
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

function show(filter: LibraryFilter) {
  act(() => {
    root.render(
      <StrictMode>
        <LibraryTree filter={filter} />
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
    expect(message).toContain("1 DecksOne")
    expect(message).toContain("1 MapsOne")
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
})
