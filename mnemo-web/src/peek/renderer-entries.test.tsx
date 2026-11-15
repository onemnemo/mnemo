// @vitest-environment jsdom

/**
 * A renderer nobody can reach is dead code. One entry point per renderer, each on a menu
 * or a header that already existed, checked to build the item its renderer expects.
 */

import { act, StrictMode, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CardViewDto, DeckSummaryDto } from "@/api/types"
import { BrowseRow, type BrowseRowActions } from "@/flashcards/browse/components/BrowseRow"

import { usePeekStore } from "./store"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/app/router", () => ({ navigate: vi.fn() }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const CARD_VIEW = {
  card: {
    id: "c1",
    deckId: "d1",
    front: "front",
    back: "back",
    tags: [],
    attachments: [],
    state: "review",
    isFlagged: false,
  },
  schedule: { lapses: 0, due: "2026-01-01T00:00:00Z" },
} as unknown as CardViewDto

let container: HTMLElement
let root: Root

const initial = usePeekStore.getState()

function mount(node: ReactNode): void {
  act(() => root.render(<StrictMode>{node}</StrictMode>))
}

function chooseItem(label: string): void {
  const item = [...document.querySelectorAll("[role='menuitem']")].find(
    (element) => element.textContent === label,
  )
  expect(item, `no menu item labelled ${label}`).not.toBeUndefined()
  act(() => (item as HTMLElement).click())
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

describe("a card from the browse table", () => {
  it("opens with the row's own view and deck name, so the renderer needs no fetch", () => {
    const actions = {
      onPeek: () => {},
      onEdit: () => {},
      onFlag: () => {},
      onSuspend: () => {},
      onMove: () => {},
      onReschedule: () => {},
      onDelete: () => {},
    } satisfies BrowseRowActions

    mount(
      <BrowseRow
        view={CARD_VIEW}
        deckName="Anatomy"
        selected={false}
        onToggleSelect={() => {}}
        moveTargets={[] as DeckSummaryDto[]}
        actions={actions}
        now={Date.parse("2026-01-01T00:00:00Z")}
      />,
    )

    const row = container.querySelector<HTMLElement>("[role='row']")
    act(() => {
      row!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    })
    chooseItem("PeekOpenInSidePeek")

    expect(usePeekStore.getState().item).toEqual({
      kind: "card",
      id: "c1",
      deckId: "d1",
      deckName: "Anatomy",
      view: CARD_VIEW,
    })
  })
})
