// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import type { CardPageDto, CardViewDto } from "@/api/types"

import { useDeckView } from "../store"
import { CardTable } from "./CardTable"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

vi.mock("@/components/icon/AppIcon", () => ({
  AppIcon: ({ name }: { name: string }) => <span data-icon={name} />,
}))

function view(id: string): CardViewDto {
  return {
    card: {
      id,
      deckId: "d1",
      type: "classic",
      front: id,
      back: id,
      tags: [],
      state: "active",
      isFlagged: false,
      attachments: [],
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    },
    schedule: {
      dueDate: "2026-02-01T00:00:00Z",
      stability: null,
      difficulty: null,
      reps: 0,
      lapses: 0,
      fsrsState: "new",
      learningStepIndex: 0,
      lastReviewedAt: null,
    },
  }
}

const IDS = ["a", "b", "c", "d", "e"]
const PAGE: CardPageDto = { items: IDS.map(view), totalCount: IDS.length, offset: 0, limit: 50 }

const realElementFromPoint = document.elementFromPoint
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  useDeckView.setState({ selected: new Set() })
  document.elementFromPoint = (_x: number, y: number) => host.querySelectorAll("[data-card-id]")[y] ?? null
  const noop = () => {}
  act(() =>
    root.render(
      <CardTable
        page={PAGE}
        deckTotal={IDS.length}
        canMove={false}
        actions={{ onEdit: noop, onFlag: noop, onSuspend: noop, onChooseDeck: noop, onReschedule: noop, onDelete: noop }}
        now={Date.UTC(2026, 0, 15)}
        introDays={new Map()}
      />,
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  document.elementFromPoint = realElementFromPoint
})

const sorted = () => [...useDeckView.getState().selected].sort()

function press(index: number, init: PointerEventInit = {}) {
  const strip = host.querySelectorAll("[data-card-id] [data-row-check]")[index]
  act(() => strip.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientY: index, ...init })))
}

function release() {
  act(() => window.dispatchEvent(new PointerEvent("pointerup")))
}

it("selects the cards a drag passes down the checkbox column", () => {
  press(1)
  act(() => window.dispatchEvent(new PointerEvent("pointermove", { clientY: 3 })))
  release()
  expect(sorted()).toEqual(["b", "c", "d"])
})

it("selects a range with a shift press from the last card pressed", () => {
  press(0)
  release()
  press(3, { shiftKey: true })
  release()
  expect(sorted()).toEqual(["a", "b", "c", "d"])
})

it("puts the selection back when Escape comes mid-drag", () => {
  press(0)
  act(() => window.dispatchEvent(new PointerEvent("pointermove", { clientY: 2 })))
  expect(sorted()).toEqual(["a", "b", "c"])
  act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })))
  expect(sorted()).toEqual([])
  release()
})
