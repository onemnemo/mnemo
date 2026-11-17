// @vitest-environment jsdom

/**
 * Saved tabs whose page is gone are dropped once the library has answered. While it is loading
 * or has failed, a missing item proves nothing, so no tab may be dropped.
 */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { emptyModel, modelOf } from "./model"
import { useTabs } from "./store"
import { useTabItems } from "./useTabItems"

const library = vi.hoisted(() => ({
  state: { items: [] as unknown[], loading: false, failed: false },
}))

vi.mock("@/library/api", () => ({
  useLibraryData: () => ({ folders: [], retry: () => {}, ...library.state }),
}))
vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Probe() {
  useTabItems()
  return null
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  useTabs.setState({ ...modelOf(["notes/live", "notes/dead"], 0), ready: true })
  library.state = { items: [{ id: "live", kind: "note", title: "Live" }], loading: false, failed: false }
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useTabs.setState({ ...emptyModel(), ready: false })
})

const mount = () => act(() => root.render(<Probe />))
const open = () => useTabs.getState().tabs.length

describe("useTabItems", () => {
  it("keeps every tab while the library is loading", () => {
    library.state = { ...library.state, loading: true }
    mount()
    expect(open()).toBe(2)
  })

  it("keeps every tab when the library could not be read", () => {
    library.state = { ...library.state, failed: true }
    mount()
    expect(open()).toBe(2)
  })

  it("drops a tab whose page is gone once the library has loaded, and only once", () => {
    mount()
    expect(open()).toBe(1)

    act(() => useTabs.setState({ ...modelOf(["notes/live", "notes/dead"], 0), ready: true }))
    expect(open()).toBe(2)
  })
})
