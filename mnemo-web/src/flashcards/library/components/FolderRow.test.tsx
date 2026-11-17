// @vitest-environment jsdom

/** Renaming from either menu leaves the inline field mounted on the real row. */

import { act, StrictMode, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { TreeDrag } from "@/library/useLibraryDrag"
import type { FolderRowModel } from "../tree"
import { FolderRow } from "./FolderRow"

const mocks = vi.hoisted(() => ({
  saveFolder: vi.fn(async () => {}),
}))

vi.mock("@/library/api", () => ({
  useRenameLibraryFolder: () => ({ mutateAsync: mocks.saveFolder }),
}))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const drag: TreeDrag = {
  sourceKey: null,
  handle: null,
  target: null,
  ghostRef: { current: null },
  placeGhost: () => {},
  press: () => {},
  suppressClick: () => false,
}

const row = (expanded: boolean): FolderRowModel => ({
  kind: "folder",
  id: "f1",
  depth: 0,
  folder: { id: "f1", name: "Anatomy", parentId: null, order: 0 } as FolderRowModel["folder"],
  counts: { new: 2, learning: 1, due: 4, deckCount: 3 },
  expanded,
})

let container: HTMLElement
let root: Root

beforeEach(() => {
  vi.clearAllMocks()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function mount(node: ReactNode): void {
  act(() => root.render(<StrictMode>{node}</StrictMode>))
}

function mountRow(expanded = true): void {
  mount(<FolderRow row={row(expanded)} onToggle={() => {}} onImport={() => {}} onExport={() => {}} onDelete={() => {}} drag={drag} />)
}

/** The editor mounts on a microtask, then Radix restores focus from a timeout. Run both in order. */
async function settle(): Promise<void> {
  await act(async () => {})
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function rowElement(): HTMLElement {
  const element = container.querySelector<HTMLElement>("[role='row']")
  expect(element).not.toBeNull()
  return element!
}

function nameInput(): HTMLInputElement | null {
  return container.querySelector<HTMLInputElement>("input")
}

function openEditor(): HTMLInputElement {
  const input = nameInput()
  expect(input, "the name editor is not on screen").not.toBeNull()
  return input!
}

/** Every menu row currently on screen, by its label. */
function rowLabels(): string[] {
  return [...document.querySelectorAll("[role='menuitem']")].map((el) => el.textContent?.trim() ?? "")
}

function openContextMenu(): void {
  act(() => {
    // The press that raises the menu focuses the row first, and that is the element Radix
    // hands focus back to on the way out, so the row has to hold it here too.
    rowElement().focus()
    rowElement().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
  })
}

function openOverflowMenu(): void {
  const button = container.querySelector("button")
  expect(button).not.toBeNull()
  act(() => {
    button!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
  })
}

function chooseMenuItem(label: string): void {
  const item = [...document.querySelectorAll("[role='menuitem']")].find((el) => el.textContent === label)
  expect(item, `no menu item labelled ${label}`).not.toBeUndefined()
  act(() => {
    ;(item as HTMLElement).click()
  })
}

/** React tracks the value it last wrote, so a bare assignment reads back as no change. */
function type(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
  act(() => {
    setter?.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

function pressKey(target: EventTarget, key: string): void {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
  })
}

describe("FolderRow rename", () => {
  it("leaves the editor on screen when rename comes from the right-click menu", async () => {
    mountRow()

    openContextMenu()
    chooseMenuItem("RenameFolder")
    await settle()

    expect(nameInput()).not.toBeNull()
    expect(nameInput()?.value).toBe("Anatomy")
  })

  it("leaves the editor on screen when rename comes from the overflow menu", async () => {
    mountRow()

    openOverflowMenu()
    chooseMenuItem("RenameFolder")
    await settle()

    expect(nameInput()).not.toBeNull()
    expect(nameInput()?.value).toBe("Anatomy")
  })

  it("still opens the editor on a double click", async () => {
    mountRow()

    act(() => {
      rowElement().dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
    })
    await settle()

    expect(nameInput()).not.toBeNull()
  })

  it("does not open the editor on a double click of the overflow button", async () => {
    mountRow()

    act(() => {
      container.querySelector("button")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))
    })
    await settle()

    expect(nameInput()).toBeNull()
  })

  it("saves the typed name on Enter", async () => {
    mountRow()

    openContextMenu()
    chooseMenuItem("RenameFolder")
    await settle()

    const input = openEditor()
    type(input, "Physiology")
    pressKey(input, "Enter")
    await settle()

    expect(mocks.saveFolder).toHaveBeenCalledWith({
      folder: expect.objectContaining({ id: "f1" }),
      name: "Physiology",
    })
    expect(nameInput()).toBeNull()
  })

  it("saves the typed name when focus goes elsewhere", async () => {
    mountRow()

    openContextMenu()
    chooseMenuItem("RenameFolder")
    await settle()

    const input = openEditor()
    type(input, "Physiology")

    const elsewhere = document.createElement("button")
    document.body.appendChild(elsewhere)
    act(() => elsewhere.focus())
    await settle()

    expect(mocks.saveFolder).toHaveBeenCalledTimes(1)
    expect(nameInput()).toBeNull()
    elsewhere.remove()
  })

  it("throws the typed name away on Escape", async () => {
    mountRow()

    openContextMenu()
    chooseMenuItem("RenameFolder")
    await settle()

    const input = openEditor()
    type(input, "Physiology")
    pressKey(input, "Escape")
    await settle()

    expect(mocks.saveFolder).not.toHaveBeenCalled()
    expect(nameInput()).toBeNull()
  })
})

describe("FolderRow menus", () => {
  describe("toggling", () => {
    function mountToggling(): ReturnType<typeof vi.fn> {
      const onToggle = vi.fn()
      mount(<FolderRow row={row(false)} onToggle={onToggle} onImport={() => {}} onExport={() => {}} onDelete={() => {}} drag={drag} />)
      return onToggle
    }

    it("toggles once when the overflow menu item is clicked", async () => {
      const onToggle = mountToggling()

      openOverflowMenu()
      chooseMenuItem("ExpandFolder")
      await settle()

      expect(onToggle).toHaveBeenCalledTimes(1)
    })

    it("toggles once when the overflow menu item is chosen with Enter", async () => {
      const onToggle = mountToggling()

      openOverflowMenu()
      const item = [...document.querySelectorAll("[role='menuitem']")].find((el) => el.textContent === "ExpandFolder")
      act(() => {
        item!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
      })
      await settle()

      expect(onToggle).toHaveBeenCalledTimes(1)
    })

    it("toggles once from the right-click menu", async () => {
      const onToggle = mountToggling()

      openContextMenu()
      chooseMenuItem("ExpandFolder")
      await settle()

      expect(onToggle).toHaveBeenCalledTimes(1)
    })

    it("does not toggle when the overflow button itself is clicked", () => {
      const onToggle = mountToggling()

      act(() => container.querySelector("button")!.click())

      expect(onToggle).not.toHaveBeenCalled()
    })

    it("toggles once on a row click and once on Enter", () => {
      const onToggle = mountToggling()

      act(() => rowElement().click())
      expect(onToggle).toHaveBeenCalledTimes(1)

      act(() => {
        rowElement().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
      })
      expect(onToggle).toHaveBeenCalledTimes(2)
    })
  })

  it("offers the same verbs in the same order on both of the row's surfaces", async () => {
    mountRow(false)

    openContextMenu()
    const fromRightClick = rowLabels()
    pressKey(document, "Escape")
    await settle()
    expect(rowLabels()).toEqual([])

    openOverflowMenu()
    const fromOverflow = rowLabels()

    expect(fromRightClick).toEqual(["ExpandFolder", "RenameFolder", "ImportHere", "Export", "DeleteFolder"])
    expect(fromOverflow).toEqual(fromRightClick)
  })

  // Rename is the only verb that keeps focus. Holding it for the whole menu would leave a
  // keyboard user on the body after Escape or a twirl, with the next Tab back at the top of
  // the page and the overflow button faded out again.
  it("hands the row back its focus when the right-click menu closes on anything else", async () => {
    mountRow()

    openContextMenu()
    chooseMenuItem("CollapseFolder")
    await settle()

    expect(document.activeElement).toBe(rowElement())
  })

  it("hands the overflow button back its focus when its menu is dismissed", async () => {
    mountRow()
    const button = container.querySelector("button")

    openOverflowMenu()
    pressKey(document, "Escape")
    await settle()

    expect(document.activeElement).toBe(button)
  })
})
