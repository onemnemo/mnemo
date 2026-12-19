// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { useI18nStore } from "@/i18n/store"

import { englishMindmap } from "./panel/test-strings"
import { SyncConflictStrip } from "./SyncConflictStrip"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeAll(() => useI18nStore.setState({ bundle: { Mindmap: englishMindmap() } }))

beforeEach(() => {
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("SyncConflictStrip", () => {
  it("shows the other device's text and reports the choice", () => {
    const onChoose = vi.fn()
    act(() => root.render(<SyncConflictStrip other="Plan the weekend trip" onChoose={onChoose} />))

    expect(container.textContent).toContain("Another device edited this text before it synced")
    expect(container.textContent).toContain("Plan the weekend trip")

    const buttons = [...container.querySelectorAll("button")]
    expect(buttons.map((button) => button.textContent)).toEqual(["Use other version", "Keep current version"])
    act(() => buttons[0]!.click())
    act(() => buttons[1]!.click())
    expect(onChoose.mock.calls).toEqual([["other"], ["keep"]])
  })
})
