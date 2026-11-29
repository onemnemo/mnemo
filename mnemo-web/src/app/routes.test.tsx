// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DEFAULT_ROUTE, ROUTE_KEYS } from "./route-keys"
import { resolveRoute, warmRoute } from "./routes"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/overview/page/OverviewRoute", () => ({
  OverviewRoute: () => <div data-page="overview" />,
}))
vi.mock("@/notes/page/NotesRoute", () => ({ default: () => <div data-page="notes" /> }))
vi.mock("@/mindmap/page/MindmapRoute", () => ({
  MindmapRoute: () => <div data-page="mindmap" />,
}))
vi.mock("@/mindmap/page/MindmapLibraryRoute", () => ({
  MindmapLibraryRoute: () => <div data-page="mindmap-library" />,
}))
vi.mock("@/flashcards/library/LibraryPage", () => ({
  LibraryPage: () => <div data-page="flashcards" />,
}))
vi.mock("@/flashcards/browse/BrowsePage", () => ({
  BrowsePage: () => <div data-page="flashcard-browse" />,
}))
vi.mock("@/flashcards/deck/DeckPage", () => ({
  DeckPage: () => <div data-page="flashcard-deck" />,
}))
vi.mock("@/flashcards/session/SessionRoute", () => ({
  SessionRoute: () => <div data-page="flashcard-session" />,
}))
vi.mock("@/flashcards/test/TestPage", () => ({
  TestPage: () => <div data-page="flashcard-test" />,
}))
vi.mock("@/pages/TrashRoute", () => ({ TrashRoute: () => <div data-page="trash" /> }))

interface RouteCase {
  hash: string
  key: string
  page: string
  deferred: boolean
}

const ROUTES: readonly RouteCase[] = [
  { hash: "#/overview", key: "overview", page: "overview", deferred: false },
  { hash: "#/notes", key: "notes", page: "notes", deferred: true },
  { hash: "#/mindmap", key: "mindmap", page: "mindmap-library", deferred: true },
  { hash: "#/mindmap/abc", key: "mindmap", page: "mindmap", deferred: true },
  { hash: "#/flashcards", key: "flashcards", page: "flashcards", deferred: true },
  {
    hash: "#/flashcard-browse",
    key: "flashcard-browse",
    page: "flashcard-browse",
    deferred: true,
  },
  { hash: "#/flashcard-deck/d1", key: "flashcard-deck", page: "flashcard-deck", deferred: true },
  {
    hash: "#/flashcard-session/d1/review/due",
    key: "flashcard-session",
    page: "flashcard-session",
    deferred: true,
  },
  { hash: "#/flashcard-test/d1", key: "flashcard-test", page: "flashcard-test", deferred: true },
  { hash: "#/trash", key: "trash", page: "trash", deferred: true },
]

let container: HTMLElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("resolveRoute", () => {
  it("covers every key in the route table", () => {
    expect(new Set(ROUTES.map((route) => route.key))).toEqual(new Set(ROUTE_KEYS))
  })

  it.each(ROUTES)("renders the $page page for $hash", async ({ hash, key, page, deferred }) => {
    const resolved = resolveRoute(hash)
    expect(resolved.key).toBe(key)

    act(() => root.render(resolved.element))

    if (deferred) {
      expect(container.querySelector(`[data-page="${page}"]`)).toBeNull()
      expect(container.querySelector("div.min-h-full")).not.toBeNull()
    }

    await act(async () => {})

    expect(container.querySelector(`[data-page="${page}"]`)).not.toBeNull()
  })

  it("hands the path segments to the page as parameters", () => {
    expect(resolveRoute("#/flashcard-session/d1/review/due").params).toEqual([
      "d1",
      "review",
      "due",
    ])
  })

  it.each(["#/soma", "#/chat"])("falls back to the landing route for the removed %s page", (hash) => {
    const resolved = resolveRoute(hash)

    expect(resolved.key).toBe(DEFAULT_ROUTE)
    expect(resolved.params).toEqual([])
  })

  it("falls back to the landing route for a hash naming nothing", () => {
    const resolved = resolveRoute("#/there-is-no-such-page/42")

    expect(resolved.key).toBe(DEFAULT_ROUTE)
    expect(resolved.params).toEqual([])
  })

  it.each(["#/constructor", "#/__proto__", "#/toString"])(
    "falls back to the landing route for the inherited property %s",
    (hash) => {
      const resolved = resolveRoute(hash)
      expect(resolved.key).toBe(DEFAULT_ROUTE)
      expect(resolved.params).toEqual([])
    },
  )
})

describe("warmRoute", () => {
  it.each(["#/constructor", "#/__proto__", "#/toString"])(
    "prefetches nothing for the inherited property %s",
    (hash) => {
      expect(() => warmRoute(hash)).not.toThrow()
    },
  )
})

describe("loading", () => {
  it("renders the landing route without a fetch at all", () => {
    act(() => root.render(resolveRoute(`#/${DEFAULT_ROUTE}`).element))

    expect(container.querySelector('[data-page="overview"]')).not.toBeNull()
    expect(container.querySelector("div.min-h-full")).toBeNull()
  })
})
