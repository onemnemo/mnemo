// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { DeckOption } from "@/flashcards/editor/deck-options"

import { MoveMenu } from "./MoveMenu"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const option = (id: string, name: string, parent: string): DeckOption => ({
  id,
  name,
  parent,
  pathLabel: parent ? `${parent} / ${name}` : name,
  icon: null,
})
const targets = [option("r1", "Fysikk", ""), option("a1", "Intro", "Anatomy"), option("b1", "Cells", "Biology"), option("b2", "Intro", "Biology")]

let container: HTMLElement
let root: Root
const onMove = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  Element.prototype.scrollIntoView = vi.fn()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<MoveMenu targets={targets} onMove={onMove} />))
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function open() {
  await act(async () => (container.querySelector("button") as HTMLButtonElement).click())
  return document.body.querySelector("input") as HTMLInputElement
}

function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  act(() => {
    set.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

const press = (input: HTMLInputElement, key: string) =>
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })

const options = () => Array.from(document.body.querySelectorAll("[role='option']")) as HTMLElement[]
const headings = () => Array.from(document.body.querySelectorAll("h3")).map((h) => h.textContent)

describe("MoveMenu", () => {
  it("starts with an empty search on the first deck each time it opens", async () => {
    let input = await open()
    type(input, "intro")
    press(input, "ArrowDown")
    press(input, "Escape")
    press(input, "Escape")
    expect(document.body.querySelector("input")).toBeNull()

    input = await open()
    expect(input.value).toBe("")
    expect(options()).toHaveLength(4)
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[0].id)
  })

  it("opens with the search focused and decks under their folders", async () => {
    const input = await open()
    expect(document.activeElement).toBe(input)
    expect(headings()).toEqual(["Anatomy", "Biology"])
    expect(options().map((o) => o.textContent)).toEqual(["Fysikk", "Intro", "Cells", "Intro"])
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[0].id)
  })

  it("filters to a flat list and moves to the highlighted deck with the keyboard", async () => {
    const input = await open()
    type(input, "intro")
    expect(headings()).toEqual([])
    expect(options()).toHaveLength(2)
    press(input, "ArrowDown")
    press(input, "Enter")
    expect(onMove).toHaveBeenCalledWith("b2")
  })

  it("clamps the highlight at both ends of the list", async () => {
    const input = await open()
    press(input, "ArrowUp")
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[0].id)
    for (let i = 0; i < 10; i++) press(input, "ArrowDown")
    expect(input.getAttribute("aria-activedescendant")).toBe(options()[3].id)
  })

  it("clears the search on the first Escape and closes on the second", async () => {
    const input = await open()
    type(input, "cells")
    press(input, "Escape")
    expect(input.value).toBe("")
    expect(document.body.querySelector("[role='listbox']")).not.toBeNull()
    press(document.body.querySelector("input") as HTMLInputElement, "Escape")
    expect(document.body.querySelector("[role='listbox']")).toBeNull()
    expect(onMove).not.toHaveBeenCalled()
  })

  it("moves to a clicked deck", async () => {
    await open()
    act(() => options()[2].click())
    expect(onMove).toHaveBeenCalledWith("b1")
  })

  it("says so when nothing matches", async () => {
    const input = await open()
    type(input, "zzz")
    expect(options()).toHaveLength(0)
    expect(document.body.textContent).toContain("NoResultsTitle")
  })
})
