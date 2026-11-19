import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

import type { WidgetInstanceDto, WidgetSizeDto } from "@/api/types"

import { createDefaultSettings } from "./manifest"
import { findWidget } from "./registry"

export interface Mounted {
  container: HTMLElement
  unmount: () => void
}

/** Renders a registered widget at a size, the way the tile does, for the widgets' own tests. */
export function mountWidget(
  widgetId: string,
  size: WidgetSizeDto,
  options: { settings?: Record<string, string>; renderColumns?: number } = {},
): Mounted {
  const registration = findWidget(widgetId)
  if (registration === undefined) throw new Error(`No widget ${widgetId}`)

  const instance: WidgetInstanceDto = {
    instanceId: "test",
    widgetId,
    size,
    column: 0,
    row: 0,
    order: 0,
    settings: { ...createDefaultSettings(registration.manifest), ...options.settings },
  }

  const container = document.createElement("div")
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  const Component = registration.component
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <Component instance={instance} manifest={registration.manifest} renderColumns={options.renderColumns ?? size.columns} />
      </QueryClientProvider>,
    )
  })

  return {
    container,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}
