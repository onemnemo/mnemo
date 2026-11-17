// @vitest-environment jsdom

/**
 * The tabs are saved and restored, so after a render failure the crashed route has to be left
 * out of what is saved, or the next launch lands on the same throw. Other tabs are untouched.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { allowStoredRoute, readStoredTabs, resetStorageState, writeStoredTabs } from "@/app/tabs/storage"

import { forgetRouteMemory } from "./route-memory"

const error = new Error("the page fell over")

beforeEach(() => {
  resetStorageState()
})

afterEach(() => {
  localStorage.clear()
  resetStorageState()
})

describe("forgetRouteMemory", () => {
  it("saves the module's page in place of the note that crashed", () => {
    writeStoredTabs(["overview", "notes/bad"], 1)

    forgetRouteMemory("notes", error, "#/notes/bad")

    expect(readStoredTabs()).toEqual({ routes: ["overview", "notes"], active: 1 })
  })

  it("keeps it out of every later save as well", () => {
    forgetRouteMemory("notes", error, "#/notes/bad")

    writeStoredTabs(["notes/bad", "mindmap/m1"], 0)

    expect(readStoredTabs()?.routes).toEqual(["notes", "mindmap/m1"])
  })

  it("saves the route again once it has been opened afresh", () => {
    forgetRouteMemory("notes", error, "#/notes/bad")

    allowStoredRoute("notes/bad")
    writeStoredTabs(["notes/bad"], 0)

    expect(readStoredTabs()?.routes).toEqual(["notes/bad"])
  })

  it("leaves the other tabs alone", () => {
    writeStoredTabs(["notes/ok", "flashcard-deck/d1"], 0)

    forgetRouteMemory("notes", error, "#/notes/bad")

    expect(readStoredTabs()?.routes).toEqual(["notes/ok", "flashcard-deck/d1"])
  })

  it("drops a tab whose module page is what crashed", () => {
    writeStoredTabs(["overview", "mindmap"], 1)

    forgetRouteMemory("mindmap", error, "#/mindmap")

    expect(readStoredTabs()).toEqual({ routes: ["overview"], active: 0 })
  })
})
