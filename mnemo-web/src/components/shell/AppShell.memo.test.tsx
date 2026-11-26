// @vitest-environment jsdom

/** A shell re-render with the same location keeps the page element, so the page does not render again. */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AppShell } from "./AppShell"

const mocks = vi.hoisted(() => ({
  forgetRouteMemory: vi.fn(),
  hash: "#/notes/a",
  resolve: vi.fn(),
  pageRenders: vi.fn(),
}))

function Page() {
  mocks.pageRenders()
  return <p>page</p>
}

vi.mock("@/app/router", () => ({
  useHashRoute: () => mocks.hash,
  navigateTo: vi.fn(),
}))

vi.mock("@/app/routes", () => ({
  DEFAULT_ROUTE: "overview",
  resolveRoute: (hash: string) => {
    mocks.resolve(hash)
    return { key: "notes", params: [], element: <Page /> }
  },
}))

vi.mock("@/app/route-memory", () => ({ forgetRouteMemory: mocks.forgetRouteMemory }))

vi.mock("@/components/shell/sidebar/Sidebar", () => ({ Sidebar: () => <nav data-testid="rail">rail</nav> }))
vi.mock("@/components/shell/titlebar/TitleBar", () => ({ TitleBar: () => <header>topbar</header> }))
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
vi.mock("@/nav/trail", () => ({ useTrail: () => null }))

vi.mock("@/stores/shell", () => {
  const state = { sidebarCollapsed: false, toggleSidebar: vi.fn(), setSidebarCollapsed: vi.fn() }
  const useShellStore = (selector: (s: typeof state) => unknown) => selector(state)
  useShellStore.getState = () => state
  return { useShellStore }
})

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(() => {
  vi.clearAllMocks()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("AppShell page element", () => {
  it("resolves the route once per location", () => {
    act(() => root.render(<AppShell />))
    act(() => root.render(<AppShell />))
    expect(mocks.resolve).toHaveBeenCalledTimes(1)
    expect(mocks.pageRenders).toHaveBeenCalledTimes(1)

    mocks.hash = "#/notes/b"
    act(() => root.render(<AppShell />))
    expect(mocks.resolve).toHaveBeenCalledTimes(2)
    expect(mocks.resolve).toHaveBeenLastCalledWith("#/notes/b")
    expect(mocks.pageRenders).toHaveBeenCalledTimes(2)
  })
})
