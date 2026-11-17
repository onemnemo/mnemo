import { beforeEach, describe, expect, it } from "vitest"

import { usePaletteStore } from "./palette"

const store = () => usePaletteStore.getState()

describe("palette store", () => {
  beforeEach(() => usePaletteStore.setState({ open: false, mode: "search" }))

  it("toggles open on search and closed again", () => {
    store().toggle()
    expect(store()).toMatchObject({ open: true, mode: "search" })
    store().toggle()
    expect(store().open).toBe(false)
  })

  it("opens in commands mode", () => {
    store().openIn("commands")
    expect(store()).toMatchObject({ open: true, mode: "commands" })
  })

  it("closes when commands are asked for while they are showing", () => {
    store().openIn("commands")
    store().openIn("commands")
    expect(store().open).toBe(false)
  })

  it("switches an open search to commands instead of closing it", () => {
    store().toggle()
    store().openIn("commands")
    expect(store()).toMatchObject({ open: true, mode: "commands" })
  })

  it("reopens on search after being closed from commands", () => {
    store().openIn("commands")
    store().setOpen(false)
    store().setOpen(true)
    expect(store().mode).toBe("search")
  })
})
