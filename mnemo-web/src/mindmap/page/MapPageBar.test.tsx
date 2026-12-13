// @vitest-environment jsdom


import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PageBar } from "@/components/shell/pagebar/PageBar"
import { useTrail } from "@/nav/trail"

import type { MindmapFind } from "../find/useMindmapFind"
import { MapPageBar, type MapPageBarProps } from "./MapPageBar"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
const mocks = vi.hoisted(() => ({ navigate: vi.fn(), remove: vi.fn(), favourite: false, toggleFavourite: vi.fn() }))
vi.mock("@/app/router", () => ({ navigate: mocks.navigate }))
vi.mock("@/app/RouteLink", () => ({
  RouteLink: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))
vi.mock("@/library/api", () => ({
  useLibraryData: () => ({
    folders: [{ id: "f1", name: "Psychology", parentId: null, order: 0 }],
    items: [{ id: "m1", kind: "map", title: "Memory", folderId: "f1", order: 0, parentNoteId: null }],
  }),
}))
vi.mock("../api", () => ({
  useDuplicateMindmap: () => ({ mutateAsync: vi.fn() }),
  useMindmap: () => ({ data: { elements: [], edges: [] } }),
  useMapFavourite: () => ({ favourite: mocks.favourite, toggle: mocks.toggleFavourite }),
}))
vi.mock("../library/useLibraryActions", () => ({
  useLibraryActions: () => ({ fileMap: vi.fn(), deleteMap: mocks.remove }),
}))
vi.mock("../chrome/MapStyleMenu", () => ({ MapStyleMenu: () => <button type="button">style</button> }))
vi.mock("../chrome/ExportMenu", () => ({ ExportMenu: () => <button type="button">export</button> }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function findState(over: Partial<MindmapFind> = {}): MindmapFind {
  return {
    open: false,
    settled: true,
    query: "",
    count: 0,
    hits: [],
    currentId: null,
    index: -1,
    opened: 0,
    show: vi.fn(),
    close: vi.fn(),
    setQuery: vi.fn(),
    next: vi.fn(),
    previous: vi.fn(),
    ...over,
  }
}

function props(over: Partial<MapPageBarProps> = {}): MapPageBarProps {
  return {
    mapId: "m1",
    title: "Memory",
    modifiedAt: "2026-03-05T10:30:00Z",
    editor: { canUndo: true, canRedo: false, undo: vi.fn(), redo: vi.fn(), undoLabel: "Undo Move" },
    rename: { renaming: false, start: vi.fn(), commit: vi.fn(), cancel: vi.fn() },
    styleMenu: {} as MapPageBarProps["styleMenu"],
    exportMenu: { canExport: true, onExport: vi.fn(), onCopyImage: vi.fn(), onMoreFormats: vi.fn() },
    find: findState(),
    ...over,
  }
}

function Shell({ all }: { all: MapPageBarProps }) {
  const crumbs = useTrail()
  return (
    <>
      <PageBar crumbs={crumbs ?? []} />
      <MapPageBar {...all} />
    </>
  )
}

function show(all: MapPageBarProps) {
  act(() => root.render(<Shell all={all} />))
  act(() => root.render(<Shell all={all} />))
}

describe("MapPageBar", () => {
  it("publishes the folder path and the title, which opens the rename", () => {
    const all = props()
    show(all)
    expect(container.querySelector("nav")?.textContent).toBe("Title/Psychology/Memory")
    const buttons = container.querySelectorAll<HTMLButtonElement>("nav button")
    const title = buttons[buttons.length - 1]
    expect(title.textContent).toBe("Memory")
    act(() => title.click())
    expect(all.rename.start).toHaveBeenCalled()
  })

  it("turns the title into a field while renaming and commits on Enter", () => {
    const all = props({ rename: { renaming: true, start: vi.fn(), commit: vi.fn(), cancel: vi.fn() } })
    show(all)
    const field = container.querySelector<HTMLInputElement>("nav input")!
    expect(field.value).toBe("Memory")
    act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })))
    expect(all.rename.commit).toHaveBeenCalledWith("Memory", true)
  })

  it("draws the edit time and the undo and redo controls with the live label", () => {
    show(props())
    expect(container.textContent).toContain("EditedFormat")
    const undo = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!
    expect(undo.title).toBe("Undo Move")
    expect(undo.disabled).toBe(false)
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Redo"]')!.disabled).toBe(true)
  })

  it("does not take the keyboard from the canvas on a press", () => {
    show(props())
    const undo = container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true })
    undo.dispatchEvent(press)
    expect(press.defaultPrevented).toBe(true)
  })

  it("stars the map from the bar", () => {
    mocks.favourite = false
    show(props())
    const star = container.querySelector<HTMLButtonElement>('button[aria-label="Favourite"]')!
    expect(star.getAttribute("aria-pressed")).toBe("false")
    act(() => star.click())
    expect(mocks.toggleFavourite).toHaveBeenCalledOnce()
  })

  it("shows a starred map as pressed", () => {
    mocks.favourite = true
    show(props())
    expect(container.querySelector('button[aria-label="Favourite"]')!.getAttribute("aria-pressed")).toBe("true")
    mocks.favourite = false
  })

  it("lists the map menu rows in order with the counts footer", () => {
    show(props())
    const trigger = container.querySelector<HTMLElement>('button[aria-label="MapActions"]')!
    act(() => {
      trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    const menu = document.querySelector("[role='menu']")!
    const rows = [...menu.children].map((row) =>
      row.getAttribute("role") === "separator" ? "-" : (row.textContent ?? "").replace(/\s+/g, " ").trim(),
    )
    expect(rows.slice(0, 8)).toEqual(["Rename", "FindInMap", "MoveTo", "Duplicate", "OpenInNewTab", "-", "MoveToTrash", "-"])
    expect(menu.querySelector("[data-testid='map-menu-footer']")?.textContent).toContain("MapCountsFormat")
  })

  it("swaps the tools for the find field while finding, and keeps the map menu", () => {
    show(props({ find: findState({ open: true, query: "rock", count: 3, index: 0 }) }))
    expect(container.querySelector("[role='search'] input")).not.toBeNull()
    expect(container.querySelector('button[aria-label="Undo"]')).toBeNull()
    expect(container.querySelector('button[aria-label="MapActions"]')).not.toBeNull()
  })

  describe("moving to the trash", () => {
    const trash = async () => {
      show(props())
      const trigger = container.querySelector<HTMLElement>('button[aria-label="MapActions"]')!
      act(() => {
        trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
      })
      const row = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((item) => item.textContent === "MoveToTrash")!
      await act(async () => row.click())
    }

    it("leaves through the tab and does not navigate itself when the delete worked", async () => {
      mocks.navigate.mockReset()
      mocks.remove.mockReset().mockResolvedValue({ entries: [] })
      await trash()
      expect(mocks.remove).toHaveBeenCalledWith("m1")
      expect(mocks.navigate).not.toHaveBeenCalled()
    })

    it("goes back to the map when the delete failed", async () => {
      mocks.navigate.mockReset()
      mocks.remove.mockReset().mockRejectedValue(new Error("no"))
      await trash()
      expect(mocks.navigate).toHaveBeenCalledWith("mindmap", "m1")
    })
  })
})
