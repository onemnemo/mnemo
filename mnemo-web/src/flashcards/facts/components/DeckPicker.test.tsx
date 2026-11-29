// @vitest-environment jsdom

/** The deck menu: a search field that takes focus, filters as you type, and picks from the keyboard. */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DeckOption } from "@/flashcards/editor/deck-options"

import { DeckPicker } from "./DeckPicker"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const decks: DeckOption[] = Array.from({ length: 40 }, (_, index) => ({
  id: `d${index}`,
  pathLabel: `Deck ${index}`,
  name: `Deck ${index}`,
  parent: "",
  icon: null,
}))

let container: HTMLElement
let root: Root
const onChange = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  Element.prototype.scrollIntoView = vi.fn()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<DeckPicker value="d0" options={decks} onChange={onChange} triggerClass="" />))
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function open() {
  const trigger = container.querySelector("button") as HTMLButtonElement
  await act(async () => trigger.click())
  return document.body.querySelector("input") as HTMLInputElement
}

function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    set.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

function press(input: HTMLInputElement, key: string) {
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
  })
}

const options = () => Array.from(document.body.querySelectorAll("[role='option']")) as HTMLElement[]

describe("DeckPicker", () => {
  it("focuses the search and scrolls a long list", async () => {
    const input = await open()
    expect(document.activeElement).toBe(input)
    const list = document.body.querySelector("[role='listbox']") as HTMLElement
    expect(list.className).toContain("overflow-y-auto")
    expect(list.closest("[role='dialog']")?.className).toContain("max-h-")
    expect(options()).toHaveLength(40)
  })

  it("filters as you type", async () => {
    const input = await open()
    type(input, "deck 3")
    expect(options().map((option) => option.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining("Deck 3")]),
    )
    expect(options()).toHaveLength(11)
    type(input, "nothing here")
    expect(options()).toHaveLength(0)
  })

  it("moves with the arrows and picks with Enter", async () => {
    const input = await open()
    type(input, "deck 3")
    press(input, "ArrowDown")
    press(input, "ArrowDown")
    press(input, "ArrowUp")
    press(input, "Enter")
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith("d30")
  })
})
