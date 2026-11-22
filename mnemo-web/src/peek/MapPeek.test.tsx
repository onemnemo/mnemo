// @vitest-environment jsdom

/**
 * A map in the peek is the real canvas with nothing wired to edit it, or its topics as a
 * list. Both are read only, the choice between them is remembered, and a map that goes
 * away takes the peek with it. Mounted under StrictMode, which is how the app runs.
 */

import { StrictMode, act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { MindmapDocument } from "@/mindmap/model/document"

import { MapPeek } from "./renderers/MapPeek"
import { usePeekStore } from "./store"

const mocks = vi.hoisted(() => ({
  query: { data: undefined as unknown, error: null as unknown, isError: false, refetch: vi.fn() },
  canvasProps: [] as Record<string, unknown>[],
}))

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
vi.mock("@/mindmap/api", () => ({
  useMindmap: () => mocks.query,
  useMindmapTemplates: () => ({ isPending: false, data: { defaultId: "", templates: [], builtInIds: [] } }),
}))
vi.mock("@/mindmap/scene/useFontEpoch", () => ({ useFontEpoch: () => 1 }))
vi.mock("@/mindmap/scene/useRefs", () => ({ useMindmapRefs: () => new Map() }))
vi.mock("@/mindmap/scene/measurers", () => ({ sceneMeasurers: () => ({}) }))
vi.mock("@/mindmap/scene/project", () => ({
  projectScene: (document: MindmapDocument) => ({ id: document.id, elements: [], edges: [], background: "plain" }),
}))
vi.mock("@/mindmap/canvas/MindmapCanvas", () => ({
  MindmapCanvas: (props: Record<string, unknown>) => {
    mocks.canvasProps.push(props)
    return <div data-testid="canvas" />
  },
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DOCUMENT: MindmapDocument = {
  id: "m1",
  title: "Memory",
  elements: [
    { id: "r", kind: "node", content: { $type: "text", text: "Root" } },
    { id: "a", kind: "node", content: { $type: "text", text: "Sensory\nvisual input" } },
  ],
  edges: [{ id: "r-a", fromId: "r", toId: "a", kind: "hierarchy" }],
}

let container: HTMLElement
let root: Root

function mount(): void {
  act(() => root.render(<StrictMode><MapPeek mapId="m1" /></StrictMode>))
}

function choose(label: string): void {
  const radio = [...container.querySelectorAll<HTMLElement>("[role='radio']")].find((el) => el.textContent === label)
  act(() => radio!.click())
}

beforeEach(() => {
  localStorage.clear()
  mocks.canvasProps.length = 0
  mocks.query.data = DOCUMENT
  mocks.query.error = null
  mocks.query.isError = false
  usePeekStore.setState({ item: { kind: "map", id: "m1" } })
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("a map in the peek", () => {
  it("opens on the map, read only, under the map's title", () => {
    mount()
    expect(container.querySelector("h1")?.textContent).toBe("Memory")
    expect(container.querySelector("[data-testid='canvas']")).not.toBeNull()
    expect(mocks.canvasProps.at(-1)?.readOnly).toBe(true)
    expect(mocks.canvasProps.at(-1)?.onCommitMove).toBeUndefined()
  })

  it("counts the topics", () => {
    mount()
    expect(container.textContent).toContain("PeekTopicsMany")
  })

  it("switches to the outline and shows each topic with its note", () => {
    mount()
    choose("PeekViewOutline")
    expect(container.querySelector("[data-testid='canvas']")).toBeNull()
    const rows = [...container.querySelectorAll("li")]
    expect(rows).toHaveLength(1)
    expect(rows[0].textContent).toContain("Sensory")
    expect(rows[0].textContent).toContain("visual input")
  })

  it("remembers the choice for the next map", () => {
    mount()
    choose("PeekViewOutline")
    act(() => root.unmount())
    root = createRoot(container)
    mount()
    expect(container.querySelector("li")).not.toBeNull()
    expect(localStorage.getItem("mnemo.peek.mapView")).toBe("outline")
  })

  it("closes the peek when the map is gone", () => {
    mocks.query.data = undefined
    mocks.query.isError = true
    mocks.query.error = { status: 404 }
    mount()
    expect(usePeekStore.getState().item).toBeNull()
  })

  it("offers a retry when the read failed for another reason", () => {
    mocks.query.data = undefined
    mocks.query.isError = true
    mocks.query.error = { status: 500 }
    mount()
    expect(usePeekStore.getState().item).not.toBeNull()
    act(() => container.querySelector("button")!.click())
    expect(mocks.query.refetch).toHaveBeenCalled()
  })
})
