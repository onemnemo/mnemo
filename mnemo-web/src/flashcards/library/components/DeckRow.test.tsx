// @vitest-environment jsdom

/** The row opens its deck, but its Study button and overflow menu keep their own keys and clicks. */

import { act, StrictMode, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest"

import type { DeckSummaryDto } from "@/api/types"
import type { TreeDrag } from "@/library/useLibraryDrag"
import type { DeckRowModel } from "../tree"
import { DeckRow } from "./DeckRow"
import { deckMenuItems } from "./deck-row-menu-items"

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  rename: vi.fn(),
  peek: vi.fn(),
}))

vi.mock("@/peek/store", () => ({ openDeckInPeek: mocks.peek }))

vi.mock("@/app/router", () => ({ navigate: mocks.navigate }))

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

vi.mock("./useDeckMenuEntries", () => ({
  useDeckMenuEntries: (deck: DeckSummaryDto, upToDate: boolean) =>
    deckMenuItems({
      deck,
      upToDate,
      t: (_ns, key) => key,
      on: {
        open: vi.fn(),
        peek: mocks.peek,
        review: vi.fn(),
        cramDue: vi.fn(),
        cramAll: vi.fn(),
        test: vi.fn(),
        rename: mocks.rename,
        reviewSettings: vi.fn(),
        export: vi.fn(),
        remove: vi.fn(),
      },
    }),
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

const row: DeckRowModel = {
  kind: "deck",
  id: "d1",
  depth: 0,
  deck: {
    id: "d1",
    name: "Pharmacology",
    icon: null,
    folderId: null,
    totalCards: 40,
    activeCards: 40,
    lastStudied: null,
    retentionPercent: 0,
    retentionSampleSize: 0,
    dueCounts: { new: 4, learning: 3, due: 5, total: 12 },
  } as unknown as DeckSummaryDto,
  dueToday: 12,
}

let container: HTMLElement
let root: Root
let onOpen: Mock<(id: string) => void>

beforeEach(() => {
  vi.clearAllMocks()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  onOpen = vi.fn<(id: string) => void>()
  mount(<DeckRow row={row} onOpen={onOpen} drag={drag} />)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function mount(node: ReactNode): void {
  act(() => root.render(<StrictMode>{node}</StrictMode>))
}

async function settle(): Promise<void> {
  await act(async () => {})
}

function press(target: Element, key: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

function rowElement(): HTMLElement {
  return container.querySelector<HTMLElement>("[role='row']")!
}

function studyButton(): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>("button:not([aria-label])")!
}

function menuTrigger(): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>("button[aria-label='DeckMenu']")!
}

function menuItem(label: string): HTMLElement {
  const item = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent === label)
  expect(item, `no menu item labelled ${label}`).not.toBeUndefined()
  return item!
}

describe("DeckRow", () => {
  it("opens the deck on a row click and on Enter or Space on the row", () => {
    act(() => rowElement().click())
    expect(onOpen).toHaveBeenCalledTimes(1)

    press(rowElement(), "Enter")
    press(rowElement(), " ")
    expect(onOpen).toHaveBeenCalledTimes(3)
    expect(onOpen).toHaveBeenCalledWith("d1")
  })

  it("separates the card count from the last studied time with space, not a dot", () => {
    expect(rowElement().textContent).not.toContain("·")
  })

  it("opens the deck in the side peek on an Alt click", () => {
    act(() => {
      rowElement().dispatchEvent(new MouseEvent("click", { bubbles: true, altKey: true }))
    })
    expect(mocks.peek).toHaveBeenCalledWith("d1")
    expect(onOpen).not.toHaveBeenCalled()
  })

  it("leaves Enter on the Study button alone so the button can start the session", () => {
    const event = press(studyButton(), "Enter")

    expect(onOpen).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it("starts the session without opening the deck when Study is clicked", () => {
    act(() => studyButton().click())

    expect(mocks.navigate).toHaveBeenCalledWith("flashcard-session", "d1", "review", "due")
    expect(onOpen).not.toHaveBeenCalled()
  })

  it("does not open the deck for Enter or a click on the overflow button", () => {
    press(menuTrigger(), "Enter")
    act(() => menuTrigger().click())

    expect(onOpen).not.toHaveBeenCalled()
  })

  it("does not open the deck for Enter or a click inside the overflow menu", async () => {
    press(menuTrigger(), "Enter")
    await settle()

    const enter = press(menuItem("RenameDeck"), "Enter")
    expect(enter.defaultPrevented).toBe(true)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it("does not open the deck when an overflow menu item is clicked", async () => {
    press(menuTrigger(), "Enter")
    await settle()

    act(() => menuItem("RenameDeck").click())
    await settle()

    expect(mocks.rename).toHaveBeenCalledTimes(1)
    expect(onOpen).not.toHaveBeenCalled()
  })
})
