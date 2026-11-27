// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { WidgetInstanceDto } from "@/api/types"

import { useOverviewStore } from "../store"
import type { WidgetManifest } from "../widgets/manifest"
import { WidgetSettingsWindow } from "./WidgetSettingsWindow"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const plain: WidgetManifest = {
  widgetId: "test.plain",
  ns: "TestPlain",
  author: "Mnemo",
  category: "study",
  icon: "flame",
  supportedSizes: [
    { columns: 1, rows: 1 },
    { columns: 2, rows: 1 },
    { columns: 1, rows: 2 },
  ],
  defaultSize: { columns: 1, rows: 1 },
}
const withOptions: WidgetManifest = {
  ...plain,
  widgetId: "test.options",
  ns: "TestOptions",
  settings: [{ key: "showTotal", labelKey: "ShowTotal", type: "toggle", defaultValue: "true" }],
}
const manifests = [plain, withOptions]

vi.mock("../widgets/registry", () => ({
  findWidget: (id: string) =>
    manifests.filter((m) => m.widgetId === id).map((manifest) => ({ manifest, component: () => <div /> }))[0],
  widgetNameOf: (_t: unknown, id: string) => id,
}))

const instance = (widgetId: string, instanceId: string): WidgetInstanceDto => ({
  instanceId,
  widgetId,
  size: { columns: 1, rows: 1 },
  column: 0,
  row: 0,
  order: 0,
  settings: { showTotal: "true" },
})

let container: HTMLElement
let root: Root

async function open(widgetId: string): Promise<void> {
  useOverviewStore.setState({
    boardState: "ready",
    isEditMode: true,
    draft: [instance(widgetId, "a"), instance("test.plain", "b")],
    manifest: (id) => manifests.find((m) => m.widgetId === id),
    save: vi.fn(),
    settingsId: null,
  })
  const client = new QueryClient()
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <WidgetSettingsWindow />
      </QueryClientProvider>,
    ),
  )
  await act(async () => useOverviewStore.getState().openSettings("a"))
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const button = (name: string) =>
  [...dialog()!.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === name)
const radios = () => [...dialog()!.querySelectorAll<HTMLElement>('[role="radio"]')]

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  useOverviewStore.getState().leaveOverview()
})

describe("WidgetSettingsWindow", () => {
  it("offers one size per size the manifest allows, tall ones included", async () => {
    await open("test.plain")
    expect(radios().map((r) => r.textContent)).toEqual(["1×1", "2×1", "1×2"])
    expect(radios()[0].getAttribute("aria-checked")).toBe("true")
  })

  it("shows size and no option rows for a widget without options", async () => {
    await open("test.plain")
    expect(radios()).toHaveLength(3)
    expect(dialog()!.querySelector('[role="switch"]')).toBeNull()
  })

  it("shows the widget's own options below the size", async () => {
    await open("test.options")
    expect(radios()).toHaveLength(3)
    expect(dialog()!.querySelector('[role="switch"]')).not.toBeNull()
  })

  it("saves a new size through the store and closes", async () => {
    await open("test.plain")
    await act(async () => radios()[2].click())
    expect(useOverviewStore.getState().draft[0].size).toEqual({ columns: 1, rows: 1 })

    await act(async () => button("Save")!.click())
    expect(useOverviewStore.getState().draft[0].size).toEqual({ columns: 1, rows: 2 })
    expect(useOverviewStore.getState().settingsId).toBeNull()
    expect(dialog()).toBeNull()
  })

  it("leaves the tile alone on Cancel", async () => {
    await open("test.plain")
    await act(async () => radios()[1].click())
    await act(async () => button("Cancel")!.click())
    expect(useOverviewStore.getState().draft[0].size).toEqual({ columns: 1, rows: 1 })
    expect(dialog()).toBeNull()
  })

  it("removes the tile from the window", async () => {
    await open("test.plain")
    await act(async () => button("Remove")!.click())
    expect(useOverviewStore.getState().draft.map((w) => w.instanceId)).toEqual(["b"])
    expect(dialog()).toBeNull()
  })
})
