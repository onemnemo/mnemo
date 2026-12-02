// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSettingsStore } from "@/settings/store"

import { modelOf } from "./tabs/model"
import { useTabs } from "./tabs/store"
import { queryClient } from "./query-client"
import { startRoutePrefetch, warmTabData, warmTabRoute } from "./prefetch"

// The real routes module would pull every page into jsdom.
const warmRoute = vi.hoisted(() => vi.fn())
vi.mock("@/app/routes", () => ({ warmRoute, DEFAULT_ROUTE: "overview" }))

function manualSchedule() {
  let pending: (() => void) | undefined
  const schedule = (run: () => void) => {
    pending = run
    return () => {
      pending = undefined
    }
  }
  return {
    schedule,
    idle(): void {
      pending?.()
    },
  }
}

beforeEach(() => {
  localStorage.clear()
  warmRoute.mockClear()
})

function leaveTabs(routes: string[], active = 0): void {
  localStorage.setItem("mnemo.tabs", JSON.stringify({ tabs: routes.map((route) => ({ route })), active }))
}

afterEach(() => {
  localStorage.clear()
})

describe("startRoutePrefetch", () => {
  it("warms the route the window would resume on", () => {
    leaveTabs(["overview", "flashcard-deck/d1"], 1)
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)
    timer.idle()

    expect(warmRoute).toHaveBeenCalledTimes(1)
    expect(warmRoute).toHaveBeenCalledWith("#/flashcard-deck/d1")
  })

  it("warms only the tab that was showing, not every tab", () => {
    leaveTabs(["notes/n1", "mindmap/m1"], 0)
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)
    timer.idle()

    expect(warmRoute).toHaveBeenCalledTimes(1)
    expect(warmRoute).toHaveBeenCalledWith("#/notes/n1")
  })

  it("warms the page the Open to preference will activate, not the saved one", () => {
    useSettingsStore.setState({ values: { "App.OpenTo": "mindmap" } })
    leaveTabs(["notes/n1"], 0)
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)
    timer.idle()
    useSettingsStore.setState({ values: {} })

    expect(warmRoute).toHaveBeenCalledWith("#/mindmap")
    expect(warmRoute).not.toHaveBeenCalledWith("#/notes/n1")
  })

  it("warms the page the launch address names", () => {
    window.location.replace("#/flashcard-deck/d9")
    leaveTabs(["notes/n1"], 0)
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)
    timer.idle()
    window.location.replace("#")

    expect(warmRoute).toHaveBeenCalledWith("#/flashcard-deck/d9")
  })

  it("warms nothing on a profile that has never been anywhere", () => {
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)
    timer.idle()

    expect(warmRoute).not.toHaveBeenCalled()
  })

  it("does nothing until the scheduler says so", () => {
    leaveTabs(["trash"])
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)

    expect(warmRoute).not.toHaveBeenCalled()
  })

  it("can be called off before it runs", () => {
    leaveTabs(["trash"])
    const timer = manualSchedule()

    startRoutePrefetch(timer.schedule)()
    timer.idle()

    expect(warmRoute).not.toHaveBeenCalled()
  })

  it("is inert by default, so a mounted shell in a test fetches nothing", () => {
    leaveTabs(["trash"])

    startRoutePrefetch()

    expect(warmRoute).not.toHaveBeenCalled()
  })
})

describe("warming a tab", () => {
  const prefetch = vi.spyOn(queryClient, "prefetchQuery").mockResolvedValue(undefined)

  beforeEach(() => {
    prefetch.mockClear()
    useTabs.setState({ ...modelOf(["overview"], 0), ready: true })
  })

  it("warms the chunk and the note for a note tab", () => {
    warmTabRoute("notes/n1")

    expect(warmRoute).toHaveBeenCalledWith("#/notes/n1")
    expect(prefetch).toHaveBeenCalledTimes(1)
    expect(prefetch.mock.calls[0][0]).toMatchObject({ queryKey: ["notes", "note", "n1"] })
  })

  it("warms the deck summary for a deck tab", () => {
    warmTabRoute("flashcard-deck/d1")

    expect(prefetch.mock.calls[0][0]).toMatchObject({ queryKey: ["flashcards", "deck", "d1", "summary"] })
  })

  it("warms the map for a map tab", () => {
    warmTabRoute("mindmap/m1")

    expect(prefetch).toHaveBeenCalledTimes(1)
    expect(prefetch.mock.calls[0][0]).toMatchObject({ queryKey: ["mindmap", "map", "m1"] })
  })

  it("leaves the data alone when the tab shows the page already on screen", () => {
    useTabs.setState({ ...modelOf(["notes/n1", "notes/n2"], 0), ready: true })

    warmTabRoute("notes/n1")

    expect(warmRoute).toHaveBeenCalledWith("#/notes/n1")
    expect(prefetch).not.toHaveBeenCalled()
  })

  it("still warms another note while one is on screen", () => {
    useTabs.setState({ ...modelOf(["notes/n1", "notes/n2"], 0), ready: true })

    warmTabRoute("notes/n2")

    expect(prefetch).toHaveBeenCalledTimes(1)
  })

  it("skips the data while a mutation is running", () => {
    useTabs.setState({ ...modelOf(["overview"], 0), ready: true })
    const mutating = vi.spyOn(queryClient, "isMutating").mockReturnValue(1)

    warmTabRoute("notes/n9")

    expect(warmRoute).toHaveBeenCalledWith("#/notes/n9")
    expect(prefetch).not.toHaveBeenCalled()
    mutating.mockRestore()
  })

  it("fetches no item for a page with none", () => {
    warmTabRoute("trash")

    expect(warmRoute).toHaveBeenCalledWith("#/trash")
    expect(prefetch).not.toHaveBeenCalled()
  })

  it("warms only the data, never the page code, for a tab that may not open", () => {
    warmTabData("mindmap/m1")

    expect(warmRoute).not.toHaveBeenCalled()
    expect(prefetch).toHaveBeenCalledTimes(1)
  })

  it("warms no data for the page already on screen", () => {
    useTabs.setState({ ...modelOf(["mindmap/m1", "notes/n2"], 0), ready: true })

    warmTabData("mindmap/m1")

    expect(prefetch).not.toHaveBeenCalled()
  })
})
