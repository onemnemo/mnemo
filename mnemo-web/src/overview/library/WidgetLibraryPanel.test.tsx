// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { WidgetInstanceDto } from "@/api/types"

import { dialog } from "@/stores/dialog"
import { useToastStore } from "@/stores/toast"

import { useOverviewStore } from "../store"
import type { WidgetManifest } from "../widgets/manifest"
import { WidgetLibraryPanel } from "./WidgetLibraryPanel"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const once: WidgetManifest = {
  widgetId: "test.once",
  ns: "TestOnce",
  author: "Mnemo",
  category: "study",
  icon: "flame",
  supportedSizes: [
    { columns: 2, rows: 1 },
    { columns: 4, rows: 1 },
  ],
  defaultSize: { columns: 2, rows: 1 },
}
const many: WidgetManifest = {
  ...once,
  widgetId: "test.many",
  ns: "TestMany",
  category: "cards",
  defaultSize: { columns: 1, rows: 1 },
  supportedSizes: [{ columns: 1, rows: 1 }],
  allowMultiple: true,
}

vi.mock("../widgets/registry", () => {
  const fake = (manifest: WidgetManifest) => ({ manifest, component: () => <div>body</div> })
  return {
    allWidgets: () => [fake(once), fake(many)],
    findWidget: (id: string) => [once, many].filter((m) => m.widgetId === id).map(fake)[0],
    widgetNameOf: (_t: unknown, id: string) => id,
  }
})

const instance = (widgetId: string, instanceId: string): WidgetInstanceDto => ({
  instanceId,
  widgetId,
  size: { columns: 1, rows: 1 },
  column: 0,
  row: 0,
  order: 0,
  settings: {},
})

let container: HTMLElement
let root: Root
let ids = 0

const card = (index: number) =>
  document.querySelectorAll<HTMLElement>('[role="dialog"] [role="button"][aria-label]')[index]
const minus = (index: number) =>
  card(index).parentElement!.querySelector<HTMLElement>('button[aria-label^="RemoveFromHome"]') ?? undefined
const resetButton = () =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((b) => b.textContent === "ResetToDefault")!

async function open(draft: WidgetInstanceDto[]): Promise<void> {
  useOverviewStore.setState({
    boardState: "ready",
    isEditMode: true,
    isLibraryOpen: true,
    draft,
    manifest: (id) => [once, many].find((m) => m.widgetId === id),
    save: vi.fn(),
    newInstanceId: () => `new-${++ids}`,
  })
  await act(async () => root.render(<WidgetLibraryPanel />))
}

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  useOverviewStore.getState().leaveOverview()
})

describe("WidgetLibraryPanel", () => {
  it("adds a widget at its default size on one click and closes the library", async () => {
    await open([])
    await act(async () => card(0).click())

    const { draft, isLibraryOpen, lastAddedId } = useOverviewStore.getState()
    expect(draft).toHaveLength(1)
    expect(draft[0].widgetId).toBe("test.once")
    expect(draft[0].size).toEqual({ columns: 2, rows: 1 })
    expect(lastAddedId).toBe(draft[0].instanceId)
    expect(isLibraryOpen).toBe(false)
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it("adds from the keyboard", async () => {
    await open([])
    await act(async () => card(1).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })))
    expect(useOverviewStore.getState().draft.map((w) => w.widgetId)).toEqual(["test.many"])
  })

  it("ticks a widget on the board and does nothing when a second one is asked of a widget that allows one", async () => {
    await open([instance("test.once", "a")])

    expect(card(0).textContent).not.toContain("OnBoard")
    expect(card(0).getAttribute("aria-label")).toContain("OnBoard")
    expect(card(0).getAttribute("aria-description")).toBe("OnlyOnce")
    await act(async () => card(0).click())

    expect(useOverviewStore.getState().draft).toHaveLength(1)
    expect(useOverviewStore.getState().isLibraryOpen).toBe(true)
  })

  it("keeps no tick and no minus on a widget that is not on the board", async () => {
    await open([instance("test.once", "a")])
    expect(card(1).getAttribute("aria-label")).toBe("AddNamedFormat")
    expect(minus(1)).toBeUndefined()
  })

  it("removes a widget from the board with the minus, keeps the library open and lets it be added again", async () => {
    await open([instance("test.once", "a")])

    await act(async () => minus(0)!.click())

    expect(useOverviewStore.getState().draft).toHaveLength(0)
    expect(useOverviewStore.getState().isLibraryOpen).toBe(true)
    expect(minus(0)).toBeUndefined()
    expect(card(0).getAttribute("aria-description")).toBeNull()

    await act(async () => card(0).click())
    expect(useOverviewStore.getState().draft.map((w) => w.widgetId)).toEqual(["test.once"])
  })

  it("offers Undo for the removal and Undo puts the widget back", async () => {
    await open([instance("test.once", "a")])
    await act(async () => minus(0)!.click())

    const offer = useToastStore.getState().toasts.find((entry) => entry.title === "WidgetRemovedFormat")
    await act(async () => offer?.primary?.onClick())

    expect(useOverviewStore.getState().draft.map((w) => w.instanceId)).toEqual(["a"])
  })

  it("shows a count for a widget that allows more once there are two, and the minus takes one off", async () => {
    await open([instance("test.many", "a"), instance("test.many", "b")])

    expect(card(1).textContent).toContain("2")
    expect(card(1).getAttribute("aria-label")).toBe("AddNamedFormat")
    expect(card(1).getAttribute("aria-description")).toBe("OnBoardCountFormat")

    await act(async () => minus(1)!.click())
    expect(useOverviewStore.getState().draft.map((w) => w.instanceId)).toEqual(["a"])

    await act(async () => card(1).click())
    expect(useOverviewStore.getState().draft.filter((w) => w.widgetId === "test.many")).toHaveLength(2)
  })

  it("shows a tick for a single instance of a widget that allows more, and clicking the body still adds another", async () => {
    await open([instance("test.many", "a")])

    expect(card(1).getAttribute("aria-description")).toBe("OnBoard")
    await act(async () => card(1).click())

    expect(useOverviewStore.getState().draft.filter((w) => w.widgetId === "test.many")).toHaveLength(2)
    expect(useOverviewStore.getState().isLibraryOpen).toBe(false)
  })

  it("asks before resetting and leaves the board alone when declined", async () => {
    const confirm = vi.spyOn(dialog, "confirm").mockResolvedValue(false)
    await open([instance("test.once", "a")])

    await act(async () => resetButton().click())

    expect(confirm).toHaveBeenCalledOnce()
    expect(useOverviewStore.getState().draft.map((w) => w.instanceId)).toEqual(["a"])
    confirm.mockRestore()
  })
})

describe("the categories", () => {
  it("lists only those that hold a widget", async () => {
    await open([])
    const names = [...document.querySelectorAll('nav[aria-label="Categories"] button')].map((button) => button.textContent)
    expect(names).toEqual(["CategoryAll2", "CategoryStudy1", "CategoryCards1"])
  })
})
