// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AppShell } from "./AppShell"

const mocks = vi.hoisted(() => ({ hash: "#/notes/x", showOnHome: false }))

vi.mock("@/app/router", () => ({ useHashRoute: () => mocks.hash, navigateTo: vi.fn() }))
vi.mock("@/app/routes", () => ({
  DEFAULT_ROUTE: "overview",
  resolveRoute: (hash: string) => {
    const [key, ...params] = hash.replace(/^#\//, "").split("/")
    return { key, params, element: <p>page</p> }
  },
}))
vi.mock("@/app/route-memory", () => ({ forgetRouteMemory: vi.fn() }))
vi.mock("@/components/shell/sidebar/Sidebar", () => ({ Sidebar: () => <nav>rail</nav> }))
vi.mock("@/components/shell/titlebar/TitleBar", () => ({ TitleBar: () => <header>titlebar</header> }))
vi.mock("@/components/shell/topbar/Breadcrumbs", () => ({ Breadcrumbs: () => <nav>crumbs</nav> }))
vi.mock("@/components/shell/chrome/ResizeEdges", () => ({ ResizeEdges: () => null }))
vi.mock("@/components/shell/ToastHost", () => ({ ToastHost: () => null }))
vi.mock("@/peek/SidePeek", () => ({ SidePeek: () => null }))
vi.mock("@/nav/store", () => ({
  useNavCategories: () => [],
  activeNavRoute: (_categories: unknown, key: string) => key,
  navItemForRoute: () => null,
}))
vi.mock("@/nav/icons", () => ({ navIcon: () => null }))
vi.mock("@/nav/trail", () => ({ useTrail: () => null, useTrailShowsOnHome: () => mocks.showOnHome }))
vi.mock("@/stores/shell", () => {
  const state = { sidebarCollapsed: false, toggleSidebar: vi.fn(), setSidebarCollapsed: vi.fn() }
  const useShellStore = (selector: (s: typeof state) => unknown) => selector(state)
  useShellStore.getState = () => state
  return { useShellStore }
})
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(() => {
  mocks.showOnHome = false
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function show(hash: string): void {
  mocks.hash = hash
  act(() => root.render(<AppShell />))
}

describe("the page bar in the shell", () => {
  it("shows on an ordinary page", () => {
    show("#/notes/x")
    expect(container.textContent).toContain("crumbs")
  })

  it.each(["#/flashcard-session/x", "#/flashcard-test/x"])("is hidden on %s", (hash) => {
    show(hash)
    expect(container.textContent).not.toContain("crumbs")
  })

  it.each(["#/notes", "#/flashcards", "#/mindmap"])("is hidden on the module home %s", (hash) => {
    show(hash)
    expect(container.textContent).not.toContain("crumbs")
  })

  it("shows on a module home when the page asks for it", () => {
    mocks.showOnHome = true
    show("#/mindmap")
    expect(container.textContent).toContain("crumbs")
  })

  it.each(["#/notes/x", "#/mindmap/x", "#/flashcard-deck/x", "#/trash"])("stays on %s", (hash) => {
    show(hash)
    expect(container.textContent).toContain("crumbs")
  })
})
