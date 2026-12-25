// @vitest-environment jsdom

import { act, StrictMode, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { KindRow } from "@/library/KindRow"
import { NoteRow } from "@/library/NoteRow"
import type { ItemRowModel } from "@/library/tree-model"
import type { TreeDrag } from "@/library/useLibraryDrag"

import { usePeekStore } from "./store"

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  openTransfer: vi.fn(),
  undo: vi.fn(),
  mutate: vi.fn(async () => ({ id: "n9" })),
}))

vi.mock("@/databases/use-row-verbs", () => ({ useRowVerbs: () => ({ duplicate: vi.fn(), trash: vi.fn() }) }))
vi.mock("@/flashcards/api", () => ({ useDecksQuery: () => ({ data: [] }) }))
vi.mock("@/flashcards/library/components/useDeckMenuEntries", () => ({ useDeckMenuEntries: () => [] }))
vi.mock("@/mindmap/library/useLibraryActions", () => ({ useLibraryActions: () => ({}) }))
vi.mock("@/mindmap/api", async (original) => ({
  ...(await original<typeof import("@/mindmap/api")>()),
  useMapFavourite: () => ({ favourite: false, toggle: vi.fn() }),
}))
vi.mock("@/mindmap/transfer/store", () => ({
  useMindmapTransfer: (select: (state: { open: unknown }) => unknown) => select({ open: vi.fn() }),
}))
vi.mock("@/notes/api", () => ({
  readNoteSummary: vi.fn(),
  useCreateNote: () => ({ mutateAsync: mocks.mutate }),
  useUpdateNoteMetadata: () => ({ mutateAsync: mocks.mutate }),
  useRenameNote: () => ({ mutateAsync: mocks.mutate }),
  useDeleteNote: () => ({ mutateAsync: mocks.mutate }),
  useDuplicateNote: () => ({ mutateAsync: mocks.mutate }),
}))
vi.mock("@/app/router", () => ({ navigate: mocks.navigate }))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/trash/undo", () => ({ useUndoDelete: () => mocks.undo }))
vi.mock("@/notes/transfer/store", () => ({
  useNoteTransfer: (select: (state: { open: unknown }) => unknown) => select({ open: mocks.openTransfer }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const drag = {
  sourceKey: null,
  handle: null,
  target: null,
  ghostRef: { current: null },
  placeGhost: () => {},
  press: () => {},
  suppressClick: () => false,
} as unknown as TreeDrag

const row: ItemRowModel = {
  kind: "item",
  id: "n1",
  depth: 0,
  childCount: 0,
  expanded: false,
  nested: false,
  item: { id: "n1", kind: "note", title: "Cranial nerves", folderId: null, parentNoteId: null, order: 0 },
}

let container: HTMLElement
let root: Root

const initial = usePeekStore.getState()

function mount(node: ReactNode): void {
  act(() => root.render(<StrictMode>{node}</StrictMode>))
}

function rowElement(): HTMLElement {
  const element = container.querySelector<HTMLElement>("[role='treeitem']")
  expect(element).not.toBeNull()
  return element!
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  usePeekStore.setState({ ...initial, item: null, nonce: 0 })
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("opening a note in the side peek from the tree", () => {
  it("offers the entry in the note actions", () => {
    mount(<NoteRow row={row} treeKey="note:n1" selected={false} drag={drag} onToggleNote={() => {}} />)
    act(() => {
      rowElement().focus()
      rowElement().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })

    const labels = [...document.querySelectorAll("[role='menuitem']")].map((item) => item.textContent)
    expect(labels).toContain("PeekOpenInSidePeek")
    expect(labels).toContain("OpenInNewTab")
  })

  it("opens the row's own note from the menu, without navigating", () => {
    mount(<NoteRow row={row} treeKey="note:n1" selected={false} drag={drag} onToggleNote={() => {}} />)
    act(() => {
      rowElement().focus()
      rowElement().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })

    const item = [...document.querySelectorAll("[role='menuitem']")].find(
      (element) => element.textContent === "PeekOpenInSidePeek",
    )
    act(() => (item as HTMLElement).click())

    expect(usePeekStore.getState().item).toEqual({ kind: "note", id: "n1" })
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it("opens it on Alt and Enter, and navigates on Enter alone", () => {
    mount(<NoteRow row={row} treeKey="note:n1" selected={false} drag={drag} onToggleNote={() => {}} />)

    act(() => {
      rowElement().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true, cancelable: true }),
      )
    })
    expect(usePeekStore.getState().item).toEqual({ kind: "note", id: "n1" })
    expect(mocks.navigate).not.toHaveBeenCalled()

    usePeekStore.getState().closePeek()
    act(() => {
      rowElement().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
    })
    expect(mocks.navigate).toHaveBeenCalledWith("notes", "n1")
    expect(usePeekStore.getState().item).toBeNull()
  })

  it("opens it on Alt and click, and navigates on a plain click", () => {
    mount(<NoteRow row={row} treeKey="note:n1" selected={false} drag={drag} onToggleNote={() => {}} />)

    act(() => {
      rowElement().dispatchEvent(new MouseEvent("click", { altKey: true, bubbles: true, cancelable: true }))
    })
    expect(usePeekStore.getState().item).toEqual({ kind: "note", id: "n1" })
    expect(mocks.navigate).not.toHaveBeenCalled()

    usePeekStore.getState().closePeek()
    act(() => {
      rowElement().dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    })
    expect(mocks.navigate).toHaveBeenCalledWith("notes", "n1")
  })
})

describe("opening a map in the side peek from the tree", () => {
  const mapRow = { ...row, item: { id: "m1", kind: "map", title: "Memory", folderId: null, parentNoteId: null, order: 0 } } as typeof row

  it("opens it on Alt and click, and navigates on a plain click", () => {
    mount(<KindRow row={mapRow} treeKey="map:m1" selected={false} drag={drag} />)

    act(() => {
      rowElement().dispatchEvent(new MouseEvent("click", { altKey: true, bubbles: true, cancelable: true }))
    })
    expect(usePeekStore.getState().item).toEqual({ kind: "map", id: "m1" })
    expect(mocks.navigate).not.toHaveBeenCalled()

    usePeekStore.getState().closePeek()
    act(() => {
      rowElement().dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
    })
    expect(mocks.navigate).toHaveBeenCalledWith("mindmap", "m1")
  })

  it("offers the entry in the map actions", () => {
    mount(<KindRow row={mapRow} treeKey="map:m1" selected={false} drag={drag} />)
    act(() => {
      rowElement().focus()
      rowElement().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })
    const item = [...document.querySelectorAll("[role='menuitem']")].find(
      (element) => element.textContent === "PeekOpenInSidePeek",
    )
    expect(item).not.toBeUndefined()
    act(() => (item as HTMLElement).click())
    expect(usePeekStore.getState().item).toEqual({ kind: "map", id: "m1" })
  })
})
