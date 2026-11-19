// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { QueryClientProvider } from "@tanstack/react-query"
import { describe, expect, it, vi } from "vitest"

import type { WidgetInstanceDto } from "@/api/types"
import { apiFetch } from "@/api/client"

import { createSampleClient } from "./sample-data"
import { createDefaultSettings } from "./widgets/manifest"
import { allWidgets } from "./widgets/registry"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  apiFetch: vi.fn(() => Promise.reject(new Error("the sample client must not reach the Host"))),
}))

describe("the sample client", () => {
  it("answers every widget at its default settings without asking the Host", async () => {
    const client = createSampleClient((_ns, key) => key)

    for (const { manifest, component: Body } of allWidgets()) {
      const size = manifest.defaultSize
      const instance: WidgetInstanceDto = {
        instanceId: `sample:${manifest.widgetId}`,
        widgetId: manifest.widgetId,
        size,
        column: 0,
        row: 0,
        order: 0,
        settings: createDefaultSettings(manifest),
      }
      const container = document.createElement("div")
      document.body.appendChild(container)
      const root = createRoot(container)
      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <Body instance={instance} manifest={manifest} renderColumns={size.columns} />
          </QueryClientProvider>,
        )
      })
      await act(async () => {})
      act(() => root.unmount())
      container.remove()
    }

    expect(vi.mocked(apiFetch)).not.toHaveBeenCalled()
  })
})
