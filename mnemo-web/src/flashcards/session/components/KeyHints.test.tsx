// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Keybind } from "@/keybinds/types"
import { useKeybindStore } from "@/keybinds/store"

import { PostRevealHint, PreRevealHint } from "./KeyHints"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

const bind = (actionId: string, chord: string): Keybind => ({
  actionId,
  namespace: "flashcards-session",
  scope: "Local",
  enabled: true,
  allowedDuringTextCapture: false,
  toggleOnRepeat: false,
  bindings: [{ kind: "Chord", chord }],
  isOverridden: false,
})

const DEFAULTS = [
  bind("flashcards-session.edit", "E"),
  bind("flashcards-session.show-masks", "M"),
  bind("flashcards-session.undo", "Primary+Z"),
  bind("flashcards-session.close", "Escape"),
]

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  useKeybindStore.getState().setKeybinds(DEFAULTS)
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const keys = () => [...host.querySelectorAll("kbd")].map((kbd) => kbd.textContent)

describe("the key hint row", () => {
  it("lists edit, undo and end before the reveal on an ordinary card", () => {
    act(() => root.render(<PreRevealHint />))

    expect(keys()).toEqual(["E", expect.stringMatching(/Z$/), "Esc"])
  })

  it("adds M between edit and undo for a hide all occlusion card", () => {
    act(() => root.render(<PreRevealHint showMasks />))

    expect(keys()).toEqual(["E", "M", expect.stringMatching(/Z$/), "Esc"])
    expect(host.textContent).toContain("StudyHintShowMasks")
  })

  it("leaves M out of the row after the reveal", () => {
    act(() => root.render(<PostRevealHint />))

    expect(keys()).not.toContain("M")
  })

  it("shows the key the reader has bound, and nothing for an unbound action", () => {
    useKeybindStore.getState().setKeybinds([bind("flashcards-session.edit", "F2"), ...DEFAULTS.slice(1, 3)])
    act(() => root.render(<PreRevealHint />))

    expect(keys()).toEqual(["F2", expect.stringMatching(/Z$/)])
  })
})
