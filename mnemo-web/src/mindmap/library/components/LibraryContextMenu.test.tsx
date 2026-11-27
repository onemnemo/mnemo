// @vitest-environment jsdom

/** A real contextmenu event on a map card and a folder card opens the same list as the overflow button. */

import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { FolderCardModel, MapCardModel } from "../shelf"
import type { LibraryActions } from "../useLibraryActions"
import { IDLE_DRAG } from "./idle-drag"
import { FolderCard } from "./FolderCard"
import { MapCard } from "./MapCard"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/i18n/store", () => ({
  useI18nStore: Object.assign((select: (state: { language: string }) => unknown) => select({ language: "en" }), {
    getState: () => ({ language: "en" }),
  }),
}))
vi.mock("@/lib/relative-date", () => ({ formatSmart: () => "today" }))
vi.mock("@/mindmap/page/MindmapThumbnail", () => ({ MindmapThumbnail: () => <span data-thumb /> }))
vi.mock("@/mindmap/transfer/store", () => ({
  useMindmapTransfer: (select: (state: { open: unknown }) => unknown) => select({ open: vi.fn() }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const map = {
  id: "m1",
  title: "Cranial nerves",
  nodeCount: 12,
  modifiedAt: "2026-01-01T00:00:00Z",
  layout: "free",
  document: {},
} as unknown as MapCardModel

const folder = {
  id: "f1",
  folder: { id: "f1", name: "Anatomy" },
  mapCount: 2,
  modifiedAt: "2026-01-01T00:00:00Z",
  previews: [],
} as unknown as FolderCardModel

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

function mount(node: ReactNode): void {
  act(() => root.render(node))
}

function rightClick(target: Element): void {
  act(() => {
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
  })
}

function actions(): LibraryActions {
  return {
    renameMap: vi.fn(),
    duplicateMap: vi.fn(),
    deleteMap: vi.fn(),
    renameFolder: vi.fn(),
    importIntoFolder: vi.fn(),
    exportFolder: vi.fn(),
    deleteFolder: vi.fn(),
    fileMap: vi.fn(),
  } as unknown as LibraryActions
}

/** Every menu row currently on screen, by its label. */
function rowLabels(): string[] {
  return [...document.querySelectorAll("[role='menuitem']")].map((el) => el.textContent?.trim() ?? "")
}

function choose(label: string): void {
  const row = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find(
    (el) => el.textContent?.trim() === label,
  )
  expect(row, `no menu row ${label}`).toBeDefined()
  act(() => {
    row!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }))
    row!.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0 }))
    row!.click()
  })
}

describe("a map card", () => {
  it("opens the map's verbs on a right click and runs the one chosen", () => {
    const on = actions()
    mount(
      <MapCard map={map} templates={[]} defaultTemplateId="" due={0} actions={on} drag={IDLE_DRAG} onOpen={() => {}} />,
    )
    expect(rowLabels()).toEqual([])

    rightClick(container.querySelector("button")!)
    expect(rowLabels()).toEqual(["PeekOpenInSidePeek", "Rename", "Duplicate", "Export", "Delete"])

    choose("Rename")
    expect(on.renameMap).toHaveBeenCalledWith("m1", "Cranial nerves")
  })

  it("keeps the delete row destructive and wired to the map", () => {
    const on = actions()
    mount(
      <MapCard map={map} templates={[]} defaultTemplateId="" due={0} actions={on} drag={IDLE_DRAG} onOpen={() => {}} />,
    )

    rightClick(container.querySelector("button")!)
    choose("Delete")
    expect(on.deleteMap).toHaveBeenCalledWith("m1")
  })
})

describe("a folder card", () => {
  it("offers rename, import, export and delete on a right click", () => {
    const on = actions()
    mount(
      <FolderCard folder={folder} templates={[]} defaultTemplateId="" actions={on} drag={IDLE_DRAG} onOpen={() => {}} />,
    )

    rightClick(container.querySelector("button")!)
    expect(rowLabels()).toEqual(["Rename", "ImportHere", "Export", "Delete"])

    choose("ImportHere")
    expect(on.importIntoFolder).toHaveBeenCalledWith(folder.folder)

    rightClick(container.querySelector("button")!)
    choose("Delete")
    // Not the open folder, so the delete has nowhere to walk out of.
    expect(on.deleteFolder).toHaveBeenCalledWith(folder.folder, false)
  })
})

describe("a map card meta line", () => {
  it("shows only the edit time and keeps the node count in a tooltip", () => {
    mount(<MapCard map={map} templates={[]} defaultTemplateId="" due={0} actions={actions()} drag={IDLE_DRAG} onOpen={() => {}} />)

    const meta = container.querySelector("p[title]")!
    expect(meta.textContent).toBe("today")
    expect(meta.getAttribute("title")).toBe("NodeCount")
  })
})

describe("a folder card album", () => {
  const stackOf = (count: number) =>
    ({
      ...folder,
      mapCount: count,
      previews: Array.from({ length: count }, (_unused, index) => ({ id: `m${index}` })),
    }) as unknown as FolderCardModel

  it.each([1, 2, 3, 4])("draws %i previews of the maps inside", (count) => {
    mount(<FolderCard folder={stackOf(count)} templates={[]} defaultTemplateId="" actions={actions()} drag={IDLE_DRAG} onOpen={() => {}} />)

    const stack = container.querySelector("[data-folder-stack]")!
    expect(stack.getAttribute("data-folder-stack")).toBe(String(count))
    expect(stack.querySelectorAll("[data-thumb]")).toHaveLength(count)
    expect(stack.querySelectorAll("[data-album-empty]")).toHaveLength(4 - count)
  })

  it("draws four empty slots for an empty folder", () => {
    mount(<FolderCard folder={stackOf(0)} templates={[]} defaultTemplateId="" actions={actions()} drag={IDLE_DRAG} onOpen={() => {}} />)

    expect(container.querySelector("[data-thumb]")).toBeNull()
    expect(container.querySelectorAll("[data-album-empty]")).toHaveLength(4)
  })

  it("names the folder and counts its maps", () => {
    mount(<FolderCard folder={stackOf(3)} templates={[]} defaultTemplateId="" actions={actions()} drag={IDLE_DRAG} onOpen={() => {}} />)

    const text = container.textContent
    expect(text).toContain("Anatomy")
    expect(text).toContain("MapsCountMany")
  })
})
