// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { LibraryFolder, LibraryItem } from "@/library/types"

import { Breadcrumbs } from "@/components/shell/topbar/Breadcrumbs"

import { FolderCard } from "./components/FolderCard"
import { MapCard } from "./components/MapCard"
import type { FolderCardModel, MapCardModel } from "./shelf"
import type { LibraryActions } from "./useLibraryActions"
import { DROP_ATTRIBUTE, useMapDrag } from "./useMapDrag"

const state = vi.hoisted(() => ({
  folders: [] as LibraryFolder[],
  items: [] as LibraryItem[],
  mutate: vi.fn(),
  warn: vi.fn(),
}))

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/i18n/store", () => ({
  useI18nStore: Object.assign((select: (s: { language: string }) => unknown) => select({ language: "en" }), {
    getState: () => ({ language: "en" }),
  }),
}))
vi.mock("@/lib/relative-date", () => ({ formatSmart: () => "today" }))
vi.mock("@/stores/toast", () => ({ toast: { warning: state.warn } }))
vi.mock("@/library/api", () => ({
  useLibraryData: () => ({ folders: state.folders, items: state.items }),
  useApplyLibraryMove: () => ({ isPending: false, mutate: state.mutate }),
}))
vi.mock("../page/MindmapThumbnail", () => ({ MindmapThumbnail: () => <span data-thumb /> }))
vi.mock("@/mindmap/api", async (original) => ({
  ...(await original<typeof import("@/mindmap/api")>()),
  useMapFavourite: () => ({ favourite: false, toggle: vi.fn() }),
}))
vi.mock("../transfer/store", () => ({
  useMindmapTransfer: (select: (s: { open: unknown }) => unknown) => select({ open: vi.fn() }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const folder = (id: string, name: string): FolderCardModel =>
  ({ id, folder: { id, name }, mapCount: 0, modifiedAt: "", previews: [] }) as unknown as FolderCardModel
const map = (id: string, title: string): MapCardModel =>
  ({ id, title, nodeCount: 1, modifiedAt: "2026-01-01", document: {} }) as unknown as MapCardModel

const BOXES: Record<string, { left: number; top: number }> = {
  f1: { left: 0, top: 200 },
  f2: { left: 300, top: 200 },
  "": { left: 0, top: 0 },
}

const hidden = new Set<string>()

const onOpenMap = vi.fn()
const actions = {} as LibraryActions

function Page({ inFolder = false }: { inFolder?: boolean }) {
  const drag = useMapDrag()
  return (
    <div>
      {inFolder ? (
        <Breadcrumbs
          crumbs={[
            { label: "Mindmaps", onSelect: () => {}, data: { [DROP_ATTRIBUTE]: "" } },
            { label: "One", data: { [DROP_ATTRIBUTE]: "f1" } },
          ]}
        />
      ) : null}
      <FolderCard folder={folder("f1", "One")} templates={[]} defaultTemplateId="" actions={actions} drag={drag} onOpen={() => {}} />
      <FolderCard folder={folder("f2", "Two")} templates={[]} defaultTemplateId="" actions={actions} drag={drag} onOpen={() => {}} />
      <MapCard map={map("m1", "Nerves")} templates={[]} defaultTemplateId="" due={0} actions={actions} drag={drag} onOpen={onOpenMap} />
    </div>
  )
}

let container: HTMLElement
let root: Root

beforeEach(() => {
  state.folders = [
    { id: "f1", name: "One", parentId: null, order: 0 },
    { id: "f2", name: "Two", parentId: null, order: 1 },
    { id: "f3", name: "Three", parentId: "f1", order: 0 },
  ]
  state.items = [
    { id: "m1", kind: "map", title: "Nerves", folderId: null, order: 0, parentNoteId: null },
    { id: "m2", kind: "map", title: "Deep", folderId: "f1", order: 0, parentNoteId: null },
  ]
  state.mutate.mockReset()
  state.warn.mockReset()
  onOpenMap.mockReset()
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const at = this.hasAttribute(DROP_ATTRIBUTE) ? BOXES[this.getAttribute(DROP_ATTRIBUTE) ?? ""] : undefined
    const { left, top } = at ?? { left: -999, top: -999 }
    return { left, top, width: 100, height: 100, right: left + 100, bottom: top + 100, x: left, y: top, toJSON: () => ({}) }
  })
  document.elementsFromPoint = (x: number, y: number) =>
    Array.from(document.querySelectorAll(`[${DROP_ATTRIBUTE}]`)).filter((element) => {
      const box = element.getBoundingClientRect()
      return !hidden.has(element.getAttribute(DROP_ATTRIBUTE) ?? "") && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    })
  hidden.clear()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

function pointer(type: string, x: number, y: number): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { clientX: x, clientY: y, pointerId: 1, pointerType: "mouse", button: 0 })
  return event
}

const press = (node: Element, x: number, y: number) => act(() => void node.dispatchEvent(pointer("pointerdown", x, y)))
const moveTo = (x: number, y: number) => act(() => void window.dispatchEvent(pointer("pointermove", x, y)))
const release = (x: number, y: number) => act(() => void window.dispatchEvent(pointer("pointerup", x, y)))
const buttonOf = (text: string) => Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes(text))!
const click = (node: Element) => act(() => void node.dispatchEvent(new MouseEvent("click", { bubbles: true })))

describe("the maps home pointer drag", () => {
  it("files a map into the folder it is dropped on", () => {
    act(() => root.render(<Page />))
    press(buttonOf("Nerves"), 10, 500)
    moveTo(340, 240)
    release(340, 240)

    expect(state.mutate).toHaveBeenCalledTimes(1)
    expect(state.mutate.mock.calls[0][0]).toEqual({
      folderWrites: [],
      itemMoves: [{ kind: "map", id: "m1", folderId: "f2", order: 0 }],
    })
  })

  it("nests a folder inside the folder it is dropped on", () => {
    act(() => root.render(<Page />))
    press(buttonOf("Two"), 340, 240)
    moveTo(40, 240)
    release(40, 240)

    const plan = state.mutate.mock.calls[0][0]
    expect(plan.folderWrites).toEqual([expect.objectContaining({ id: "f2", parentId: "f1" })])
  })

  it("does not drop a folder into its own descendant", () => {
    state.folders = [
      { id: "f1", name: "One", parentId: null, order: 0 },
      { id: "f2", name: "Two", parentId: "f1", order: 0 },
    ]
    act(() => root.render(<Page />))
    press(buttonOf("One"), 40, 240)
    moveTo(340, 240)
    release(340, 240)

    expect(state.mutate).not.toHaveBeenCalled()
  })

  it("does nothing for a folder dropped on the crumb of its own parent", () => {
    state.folders = [
      { id: "f1", name: "One", parentId: null, order: 0 },
      { id: "f2", name: "Two", parentId: "f1", order: 0 },
    ]
    act(() => root.render(<Page inFolder />))
    press(buttonOf("Two"), 340, 240)
    moveTo(40, 240)
    release(40, 240)

    expect(state.mutate).not.toHaveBeenCalled()
  })

  it("ignores a drop zone that is not drawn at the pointer", () => {
    hidden.add("f2")
    act(() => root.render(<Page />))
    press(buttonOf("Nerves"), 10, 500)
    moveTo(340, 240)
    release(340, 240)

    expect(state.mutate).not.toHaveBeenCalled()
  })

  it("moves a map out through the root crumb", () => {
    state.items = [{ id: "m1", kind: "map", title: "Nerves", folderId: "f1", order: 0, parentNoteId: null }]
    act(() => root.render(<Page inFolder />))
    press(buttonOf("Nerves"), 10, 500)
    moveTo(40, 40)
    release(40, 40)

    expect(state.mutate.mock.calls[0][0].itemMoves).toEqual([{ kind: "map", id: "m1", folderId: null, order: 0 }])
  })

  it("shows the move error when the server refuses the drop", () => {
    state.mutate.mockImplementation((_plan: unknown, options: { onError: () => void }) => options.onError())
    act(() => root.render(<Page />))
    press(buttonOf("Two"), 340, 240)
    moveTo(40, 240)
    release(40, 240)

    expect(state.warn).toHaveBeenCalledWith("MoveErrorTitle", { description: "MoveErrorMessage" })
  })

  it("still opens a map on a plain click", () => {
    act(() => root.render(<Page />))
    const card = buttonOf("Nerves")
    press(card, 10, 500)
    moveTo(12, 502)
    release(12, 502)
    click(card)

    expect(onOpenMap).toHaveBeenCalledWith("m1")
    expect(state.mutate).not.toHaveBeenCalled()
  })

  it("swallows the click that ends a drag", () => {
    act(() => root.render(<Page />))
    const card = buttonOf("Nerves")
    press(card, 10, 500)
    moveTo(340, 240)
    release(340, 240)
    click(card)

    expect(onOpenMap).not.toHaveBeenCalled()
  })

  it("cancels on Escape", () => {
    act(() => root.render(<Page />))
    press(buttonOf("Nerves"), 10, 500)
    moveTo(340, 240)
    act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })))
    release(340, 240)

    expect(state.mutate).not.toHaveBeenCalled()
  })
})
