// @vitest-environment jsdom

/**
 * The peek's shape is the part of it that survives a restart, so it is checked against
 * real storage: what is written on each change, what comes back, and what happens when
 * what comes back is nonsense. The item is checked for the opposite reason, that it must
 * never be written at all.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  clampPeekWidth,
  closePeekForItem,
  escapeClosesPeek,
  usePeekStore,
  PEEK_DEFAULT_WIDTH,
  PEEK_MAX_WIDTH,
  PEEK_MIN_WIDTH,
} from "./store"

const NOTE = { kind: "note", id: "n1" } as const

/** Reloads the module with whatever is in storage, which is what a relaunch does. */
async function reload(): Promise<typeof import("./store")> {
  vi.resetModules()
  return import("./store")
}

const initial = usePeekStore.getState()

beforeEach(() => {
  localStorage.clear()
  usePeekStore.setState({ ...initial, item: null, nonce: 0 })
})

afterEach(() => {
  vi.resetModules()
})

describe("peek store shape", () => {
  it("clamps a width to the range the panel reads well at", () => {
    expect(clampPeekWidth(10)).toBe(PEEK_MIN_WIDTH)
    expect(clampPeekWidth(5000)).toBe(PEEK_MAX_WIDTH)
    expect(clampPeekWidth(520.4)).toBe(520)
  })

  it("writes width, placement and fold to storage", () => {
    const store = usePeekStore.getState()
    store.setWidth(640)
    store.setPlacement("docked")
    store.toggleCollapsed()

    expect(localStorage.getItem("mnemo.peek.width")).toBe("640")
    expect(localStorage.getItem("mnemo.peek.placement")).toBe("docked")
    expect(localStorage.getItem("mnemo.peek.collapsed")).toBe("true")
  })

  it("removes the stored side, pin and background settings and reads none of them", async () => {
    const store = usePeekStore.getState()
    store.setWidth(640)
    store.setPlacement("docked")
    store.toggleCollapsed()
    expect(Object.keys(localStorage).sort()).toEqual([
      "mnemo.peek.collapsed",
      "mnemo.peek.placement",
      "mnemo.peek.width",
    ])

    localStorage.setItem("mnemo.peek.side", "left")
    localStorage.setItem("mnemo.peek.pinned", "true")
    localStorage.setItem("mnemo.peek.alpha", "50")
    const state = (await reload()).usePeekStore.getState()
    expect(localStorage.getItem("mnemo.peek.side")).toBeNull()
    expect(localStorage.getItem("mnemo.peek.pinned")).toBeNull()
    expect(localStorage.getItem("mnemo.peek.alpha")).toBeNull()
    expect(state).not.toHaveProperty("side")
    expect(state).not.toHaveProperty("pinned")
    expect(state).not.toHaveProperty("alpha")
  })

  it("reads the stored shape back on the next launch", async () => {
    localStorage.setItem("mnemo.peek.width", "700")
    localStorage.setItem("mnemo.peek.placement", "docked")

    const state = (await reload()).usePeekStore.getState()

    expect(state.width).toBe(700)
    expect(state.placement).toBe("docked")
  })

  it("clamps and falls back on a stored value that makes no sense", async () => {
    localStorage.setItem("mnemo.peek.width", "99999")
    localStorage.setItem("mnemo.peek.placement", "sideways")

    const state = (await reload()).usePeekStore.getState()

    expect(state.width).toBe(PEEK_MAX_WIDTH)
    expect(state.placement).toBe("overlay")
  })

  it("starts from the defaults with nothing stored", async () => {
    const state = (await reload()).usePeekStore.getState()

    expect(state.width).toBe(PEEK_DEFAULT_WIDTH)
    expect(state.placement).toBe("overlay")
    expect(state.collapsed).toBe(false)
  })

  it("never persists what is being shown", () => {
    usePeekStore.getState().openPeek(NOTE)
    expect(Object.keys(localStorage).some((key) => key.startsWith("mnemo.peek."))).toBe(false)
  })
})

describe("peek store behaviour", () => {
  it("shows a folded peek when something new is opened in it", () => {
    usePeekStore.getState().toggleCollapsed()
    usePeekStore.getState().openPeek(NOTE)
    expect(usePeekStore.getState().collapsed).toBe(false)
  })

  it("lets Escape close a floating peek wherever focus is", () => {
    usePeekStore.getState().openPeek(NOTE)
    expect(escapeClosesPeek(false)).toBe(true)
    expect(escapeClosesPeek(true)).toBe(true)
  })

  it("lets Escape close a docked peek only while focus is inside it", () => {
    usePeekStore.getState().openPeek(NOTE)
    usePeekStore.getState().setPlacement("docked")
    expect(escapeClosesPeek(false)).toBe(false)
    expect(escapeClosesPeek(true)).toBe(true)
  })

  it("never lets Escape close a folded peek", () => {
    usePeekStore.getState().openPeek(NOTE)
    usePeekStore.getState().toggleCollapsed()
    expect(escapeClosesPeek(true)).toBe(false)
  })

  it("drops the current item only when that item is the one that went away", () => {
    usePeekStore.getState().openPeek(NOTE)

    closePeekForItem("note", "somebody else")
    expect(usePeekStore.getState().item).toEqual(NOTE)

    closePeekForItem("card", NOTE.id)
    expect(usePeekStore.getState().item).toEqual(NOTE)

    closePeekForItem("note", NOTE.id)
    expect(usePeekStore.getState().item).toBeNull()
  })
  it("goes back instead of closing when the item that went away has a way back", () => {
    usePeekStore.getState().openPeek(NOTE)
    usePeekStore.getState().replacePeek({ kind: "note", id: "n2" })

    closePeekForItem("note", "n2")

    expect(usePeekStore.getState().item).toEqual(NOTE)
    expect(usePeekStore.getState().back).toEqual([])
  })

  it("drops the dead item from the way back as well", () => {
    usePeekStore.getState().openPeek(NOTE)
    usePeekStore.getState().replacePeek({ kind: "note", id: "n2" })
    usePeekStore.getState().replacePeek({ kind: "note", id: "n3" })
    usePeekStore.getState().replacePeek({ kind: "note", id: "n2" })

    closePeekForItem("note", "n2")

    expect(usePeekStore.getState().item).toEqual({ kind: "note", id: "n3" })
    expect(usePeekStore.getState().back.map((entry) => entry.item)).toEqual([NOTE])
  })

  it("closes once nothing alive is left to go back to", () => {
    usePeekStore.getState().openPeek({ kind: "note", id: "n2" })
    usePeekStore.getState().replacePeek({ kind: "note", id: "n3" })
    usePeekStore.getState().replacePeek({ kind: "note", id: "n2" })

    closePeekForItem("note", "n2")

    expect(usePeekStore.getState().item).toEqual({ kind: "note", id: "n3" })
    closePeekForItem("note", "n3")
    expect(usePeekStore.getState().item).toBeNull()
  })
})
