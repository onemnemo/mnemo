// @vitest-environment jsdom

/**
 * What is saved of the tabs, and what is trusted when it is read back: something else wrote the
 * key, or a crashed page is in it, or the store refuses to answer.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  clearStoredTabs,
  forgetStoredRoute,
  readStoredTabs,
  resetStorageState,
  writeStoredTabs,
} from "./storage"

beforeEach(() => {
  localStorage.clear()
  resetStorageState()
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  resetStorageState()
})

describe("saved tabs", () => {
  it("come back as they went in", () => {
    writeStoredTabs(["overview", "notes/a"], 1)

    expect(readStoredTabs()).toEqual({ routes: ["overview", "notes/a"], active: 1 })
  })

  it("read as nothing when nothing was saved", () => {
    expect(readStoredTabs()).toBeNull()
  })

  it("read as nothing when the key holds something that is not tabs", () => {
    for (const raw of ["", "not json", "42", '{"tabs":"x"}', '{"tabs":[]}', '{"tabs":[{"route":7}]}']) {
      localStorage.setItem("mnemo.tabs", raw)
      expect(readStoredTabs(), raw).toBeNull()
    }
  })

  it("skip an entry without a route and keep the rest", () => {
    localStorage.setItem("mnemo.tabs", JSON.stringify({ tabs: [{ route: "a" }, {}, { route: "b" }], active: 1 }))

    expect(readStoredTabs()?.routes).toEqual(["a", "b"])
  })

  it("save a session as its deck", () => {
    writeStoredTabs(["flashcard-session/d1/review/due"], 0)

    expect(readStoredTabs()?.routes).toEqual(["flashcard-deck/d1"])
  })

  it("keep the active tab pointing at the same tab when an earlier one is left out", () => {
    forgetStoredRoute("mindmap")
    writeStoredTabs(["mindmap", "notes/a"], 1)

    expect(readStoredTabs()).toEqual({ routes: ["notes/a"], active: 0 })
  })

  it("are not written once cleared, so a crash is not saved back", () => {
    clearStoredTabs()

    writeStoredTabs(["notes/a"], 0)

    expect(readStoredTabs()).toBeNull()
  })

  it("survive a store that refuses", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full")
    })
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked")
    })

    expect(() => writeStoredTabs(["a"], 0)).not.toThrow()
    expect(readStoredTabs()).toBeNull()
  })
})
