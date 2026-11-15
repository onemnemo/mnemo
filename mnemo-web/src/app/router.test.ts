// @vitest-environment jsdom

/**
 * Checks that recovery clears the remembered route and replaces the current history entry.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { DEFAULT_ROUTE } from "@/app/routes"
import { useSettingsStore } from "@/settings/store"

import { landingRoute, readLastRoute, resetToOverview } from "./router"

beforeEach(() => {
  localStorage.clear()
  window.location.hash = "#/notes/abc"
})

afterEach(() => {
  useSettingsStore.setState({ values: {} })
  localStorage.clear()
  window.location.hash = ""
})

describe("resetToOverview", () => {
  it("clears the remembered route and points the hash at the overview", () => {
    localStorage.setItem("mnemo.last-route", "#/notes/abc")

    resetToOverview()

    expect(readLastRoute()).toBeNull()
    expect(window.location.hash).toBe("#/overview")
  })

  it("replaces the crashed entry instead of leaving it one step back", () => {
    const entries = window.history.length

    resetToOverview()

    expect(window.location.hash).toBe("#/overview")
    // Replacing history prevents Back from reopening the crashed route.
    expect(window.history.length).toBe(entries)
  })

  it("still lands on the overview when nothing was remembered", () => {
    resetToOverview()

    expect(readLastRoute()).toBeNull()
    expect(window.location.hash).toBe("#/overview")
  })
})

describe("landingRoute", () => {
  it("opens the page the preference names", () => {
    useSettingsStore.setState({ values: { "App.OpenTo": "flashcards" } })

    expect(landingRoute()).toBe("flashcards")
  })

  it("falls back to the default route for a stored page that was removed", () => {
    useSettingsStore.setState({ values: { "App.OpenTo": "soma" } })

    expect(landingRoute()).toBe(DEFAULT_ROUTE)
  })

  it("resumes the last route unless it names a removed page", () => {
    localStorage.setItem("mnemo.last-route", "#/notes/abc")
    expect(landingRoute()).toBe("notes/abc")

    localStorage.setItem("mnemo.last-route", "#/soma")
    expect(landingRoute()).toBe(DEFAULT_ROUTE)
  })
})
