// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { OptionPill } from "./CellView"

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const pill = () => host.firstElementChild as HTMLElement

describe("OptionPill", () => {
  it("draws a status as a round pill marked as a status", () => {
    act(() => root.render(<OptionPill name="Done" color="green" glyph="circle-check" />))
    expect(pill().hasAttribute("data-status")).toBe(true)
    expect(pill().className).toContain("rounded-[var(--radius-pill)]")
    expect(pill().className).not.toContain("rounded-[5px]")
  })

  it("draws a select as a rectangle", () => {
    act(() => root.render(<OptionPill name="History" color="green" />))
    expect(pill().hasAttribute("data-status")).toBe(false)
    expect(pill().className).not.toContain("radius-pill")
  })

  it("keeps a status with no colour round", () => {
    act(() => root.render(<OptionPill name="Later" color={undefined} glyph="circle" />))
    expect(pill().hasAttribute("data-status")).toBe(true)
    expect(pill().className).toContain("rounded-[var(--radius-pill)]")
  })
})
