// @vitest-environment jsdom

import { act, StrictMode, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { OverviewLayoutDto } from "@/api/types"

import { PageBar } from "@/components/shell/pagebar/PageBar"
import { useToastStore } from "@/stores/toast"

import { buildLayout, useOverviewStore } from "../store"
import { lookupManifest } from "../widgets/registry"
import { OverviewRoute } from "./OverviewRoute"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface Call {
  method: string
  body: unknown
}

let calls: Call[]
let container: HTMLElement
let root: Root

function serve(status: number, body: string, persistWrites = false): void {
  let stored = body

  vi.stubGlobal(
    "fetch",
    vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET"
      const parsed = typeof init?.body === "string" ? JSON.parse(init.body) : undefined
      calls.push({ method, body: parsed })

      if (method !== "GET") {
        if (persistWrites && typeof init?.body === "string") stored = init.body
        return Promise.resolve(new Response("", { status: 204 }))
      }
      return Promise.resolve(
        new Response(stored, { status, headers: { "Content-Type": "application/json" } }),
      )
    }),
  )
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

function withClient(node: ReactNode, client: QueryClient): ReactNode {
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>
}

async function settle(turns = 8): Promise<void> {
  for (let turn = 0; turn < turns; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

async function render(client: QueryClient = newClient(), strict = true): Promise<void> {
  const tree = withClient(
    <>
      <PageBar crumbs={[]} />
      <OverviewRoute />
    </>,
    client,
  )
  await act(async () => {
    root.render(strict ? <StrictMode>{tree}</StrictMode> : tree)
  })
  await settle()
}

const saves = () => calls.filter((call) => call.method === "PUT")

beforeEach(() => {
  calls = []
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  act(() => useOverviewStore.getState().leaveOverview())
  act(() => useToastStore.setState({ toasts: [] }))
  vi.unstubAllGlobals()
})

describe("OverviewRoute", () => {
  it("shows the empty dashboard and saves nothing when the profile never saved a board", async () => {
    serve(200, "null")
    await render()

    expect(saves()).toHaveLength(0)
    expect(container.textContent).toContain("DashboardEmpty")
    expect(container.textContent).toContain("AddFirstWidget")
  })

  it("keeps the first saved board across a visit that leaves Overview and comes back", async () => {
    Element.prototype.scrollIntoView = vi.fn()
    serve(200, "null", true)
    const client = newClient()

    await render(client, false)
    act(() => {
      const store = useOverviewStore.getState()
      store.enterEdit()
      store.addWidget(lookupManifest("mnemo.today")!)
      useOverviewStore.getState().done()
    })
    await settle()
    act(() => root.unmount())
    act(() => useOverviewStore.getState().leaveOverview())
    root = createRoot(container)
    await render(client, false)

    expect(saves()).toHaveLength(1)
    expect(useOverviewStore.getState().draft.map((widget) => widget.widgetId)).toEqual(["mnemo.today"])
  })

  it("renders the error state, not the empty state, and saves nothing when the board cannot be read", async () => {
    serve(500, JSON.stringify({ error: "overview_layout_unreadable", message: "Corrupt payload." }))
    await render()

    expect(container.textContent).toContain("LayoutLoadFailed")
    expect(container.textContent).not.toContain("DashboardEmpty")
    expect(container.textContent).not.toContain("AddFirstWidget")
    expect(saves()).toHaveLength(0)
    expect(useOverviewStore.getState().boardState).toBe("error")
  })

  it("does not save when a retry from the error state fails again", async () => {
    serve(500, JSON.stringify({ error: "overview_layout_unreadable", message: "Corrupt payload." }))
    await render()

    const button = container.querySelector("button")
    expect(button).not.toBeNull()
    await act(async () => {
      button?.click()
    })
    await settle()

    expect(useOverviewStore.getState().boardState).toBe("error")
    expect(saves()).toHaveLength(0)
  })

  it("leaves a tile for a widget this build does not have off the board", async () => {
    const stored: OverviewLayoutDto = {
      schemaVersion: 3,
      profileId: "default",
      widgets: [
        {
          instanceId: "11111111-1111-1111-1111-111111111111",
          widgetId: "acme.not-installed",
          size: { columns: 2, rows: 1 },
          column: 0,
          row: 0,
          order: 0,
          settings: {},
        },
      ],
    }
    serve(200, JSON.stringify(stored))
    await render()

    expect(container.textContent).not.toContain("acme.not-installed")
    expect(container.textContent).not.toContain("WidgetUnavailable")
    expect(saves()).toHaveLength(0)
  })

  it("renders a stored board without writing it back", async () => {
    const stored: OverviewLayoutDto = {
      schemaVersion: 3,
      profileId: "default",
      widgets: [
        {
          instanceId: "22222222-2222-2222-2222-222222222222",
          widgetId: "mnemo.study-goals",
          size: { columns: 1, rows: 2 },
          column: 2,
          row: 1,
          order: 0,
          settings: {},
        },
      ],
    }
    serve(200, JSON.stringify(stored))
    await render()

    expect(useOverviewStore.getState().boardState).toBe("ready")
    expect(useOverviewStore.getState().draft).toHaveLength(1)
    expect(saves()).toHaveLength(0)
  })
})

describe("OverviewRoute edit mode", () => {
  const STORED: OverviewLayoutDto = {
    schemaVersion: 3,
    profileId: "default",
    widgets: [
      {
        instanceId: "33333333-3333-3333-3333-333333333333",
        widgetId: "mnemo.study-goals",
        size: { columns: 1, rows: 2 },
        column: 2,
        row: 1,
        order: 0,
        settings: {},
      },
    ],
  }

  const label = (node: Element) => node.textContent?.trim() ?? ""
  const resizer = () => container.querySelector<HTMLButtonElement>('button[aria-label="ResizeWidget"]')
  const settings = () => container.querySelector<HTMLButtonElement>('button[aria-label="ConfigureWidget"]')
  async function resizeBy(key: string, times = 1): Promise<void> {
    for (let step = 0; step < times; step++) {
      await act(async () => {
        resizer()?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
      })
    }
  }
  const button = (text: string) => [...container.querySelectorAll("button")].find((b) => label(b) === text)
  const removeTile = () => container.querySelector<HTMLButtonElement>('button[aria-label="RemoveWidget"]')

  async function customize(): Promise<void> {
    serve(200, JSON.stringify(STORED))
    await render()
    await act(async () => button("Customize")?.click())
    expect(button("Done")).toBeDefined()
  }

  it("swaps the page bar actions and gives the tile a remove, a settings and a resize control", async () => {
    await customize()

    expect(container.textContent).toContain("EditingHint")
    expect(button("Done")).toBeDefined()
    expect(button("Customize")).toBeUndefined()

    expect(button("AddWidget")).toBeDefined()
    expect(button("ResetLayout")).toBeUndefined()
    expect(removeTile()).not.toBeNull()
    expect(resizer()).not.toBeNull()
    expect(settings()).not.toBeNull()
    expect(container.textContent).not.toMatch(/\d×\d/)

    expect(saves()).toHaveLength(0)
  })

  it("makes widget content inert so a click meant for the tile cannot reach a row inside it", async () => {
    await customize()
    expect(container.querySelector("[inert]")).not.toBeNull()
  })

  it("persists exactly the resized board on Done", async () => {
    await customize()
    await resizeBy("ArrowRight", 2)
    expect(saves()).toHaveLength(0)

    await act(async () => button("Done")?.click())

    expect(saves()).toHaveLength(1)
    const layout = saves()[0].body as OverviewLayoutDto
    expect(layout.widgets).toHaveLength(1)
    expect(layout.widgets[0].size).toEqual({ columns: 2, rows: 2 })
    expect(layout.widgets[0].instanceId).toBe(STORED.widgets[0].instanceId)
    expect(layout.widgets[0].column).toBe(0)
    expect(layout.widgets[0].row).toBe(0)
    expect(container.textContent).not.toContain("EditingHint")
  })

  it("restores the pre-edit board on Escape and writes nothing", async () => {
    await customize()
    await resizeBy("ArrowRight")
    await act(async () => removeTile()?.click())
    expect(useOverviewStore.getState().draft).toHaveLength(0)

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
    })

    expect(buildLayout(useOverviewStore.getState())).toEqual(STORED)
    expect(saves()).toHaveLength(0)
    expect(container.textContent).not.toContain("EditingHint")
  })

  it("keeps editing when a menu has taken the Escape", async () => {
    await customize()
    const press = new KeyboardEvent("keydown", { key: "Escape", cancelable: true })
    press.preventDefault()
    await act(async () => window.dispatchEvent(press))
    expect(useOverviewStore.getState().isEditMode).toBe(true)
  })

  it("keeps the board on screen when the last tile is removed, so there is somewhere to add one back", async () => {
    await customize()
    await act(async () => removeTile()?.click())

    expect(container.textContent).not.toContain("DashboardEmpty")
  })

  it("offers Undo after a removal and puts the same tile back", async () => {
    await customize()
    await resizeBy("ArrowRight", 2)
    const resized = buildLayout(useOverviewStore.getState())

    await act(async () => removeTile()?.click())
    expect(useOverviewStore.getState().draft).toHaveLength(0)

    const [toast] = useToastStore.getState().toasts
    expect(toast.title).toBe("WidgetRemovedFormat")
    expect(toast.primary?.label).toBe("Undo")

    await act(async () => toast.primary?.onClick())

    expect(buildLayout(useOverviewStore.getState())).toEqual(resized)
    expect(saves()).toHaveLength(0)
  })

  it("shows the tile controls when focus is inside the tile, not only on hover", async () => {
    await customize()

    expect(resizer()?.className).toContain("group-focus-within:opacity-100")
    expect(settings()?.className).toContain("group-focus-within:opacity-100")
    expect(removeTile()?.className).toContain("group-focus-within:opacity-100")
    expect(removeTile()?.className).toContain("focus-visible:outline-accent")
  })
})

describe("OverviewRoute keyboard customize", () => {
  const widget = (instanceId: string, widgetId: string, size: { columns: number; rows: number }, column: number) => ({
    instanceId,
    widgetId,
    size,
    column,
    row: 0,
    order: column,
    settings: {},
  })
  const BOARD: OverviewLayoutDto = {
    schemaVersion: 3,
    profileId: "default",
    widgets: [
      widget("44444444-0000-0000-0000-000000000001", "mnemo.streak", { columns: 1, rows: 1 }, 0),
      widget("44444444-0000-0000-0000-000000000002", "mnemo.study-goals", { columns: 1, rows: 2 }, 1),
      widget("44444444-0000-0000-0000-000000000003", "mnemo.streak", { columns: 1, rows: 1 }, 2),
    ],
  }
  const FIRST = BOARD.widgets[0].instanceId

  const tiles = () => [...container.querySelectorAll<HTMLElement>("[data-tile]")]
  const status = () => container.querySelector('[role="status"][aria-live]')?.textContent
  const cells = () => useOverviewStore.getState().draft.map((w) => `${w.column},${w.row}`)

  async function key(target: Element, init: KeyboardEventInit): Promise<void> {
    await act(async () => {
      target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }))
      await new Promise((resolve) => requestAnimationFrame(resolve))
    })
  }

  async function customize(layout: OverviewLayoutDto = BOARD): Promise<void> {
    serve(200, JSON.stringify(layout))
    await render()
    const enter = [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Customize")
    await act(async () => enter?.click())
  }

  it("makes every tile one tab stop in customize mode and none outside it", async () => {
    serve(200, JSON.stringify(BOARD))
    await render()
    expect(tiles().every((tile) => !tile.hasAttribute("tabindex"))).toBe(true)

    await customize()
    expect(tiles().map((tile) => tile.tabIndex)).toEqual([0, 0, 0])
    expect(tiles()[0].getAttribute("aria-description")).toBe("WidgetTileHint")
  })

  it("moves the focused tile with Alt and the arrows, keeps focus on it and says where it went", async () => {
    await customize()
    const tile = tiles()[0]
    tile.focus()

    await key(tile, { key: "ArrowRight", altKey: true })

    const moved = useOverviewStore.getState().draft.find((w) => w.instanceId === FIRST)
    expect(`${moved?.column},${moved?.row}`).toBe("1,0")
    expect(status()).toBe("WidgetMovedFormat")
    expect(document.activeElement).toBe(container.querySelector(`[data-instance-id="${FIRST}"]`))
    expect(useOverviewStore.getState().isEditMode).toBe(true)
  })

  it("leaves a plain arrow alone and says nothing at an edge", async () => {
    await customize()
    const tile = tiles()[0]

    await key(tile, { key: "ArrowRight" })
    await key(tile, { key: "ArrowLeft", altKey: true })

    expect(cells()).toEqual(["0,0", "1,0", "2,0"])
    expect(status()).toBe("")
  })

  it("says a tile cannot move further when the pack would show the same board", async () => {
    await customize({
      ...BOARD,
      widgets: [
        widget("55555555-0000-0000-0000-000000000001", "mnemo.streak", { columns: 2, rows: 1 }, 0),
        widget("55555555-0000-0000-0000-000000000002", "mnemo.streak", { columns: 1, rows: 1 }, 2),
        widget("55555555-0000-0000-0000-000000000003", "mnemo.forecast", { columns: 4, rows: 1 }, 0),
      ],
    })
    const before = cells()

    await key(tiles()[1], { key: "ArrowRight", altKey: true })

    expect(cells()).toEqual(before)
    expect(status()).toBe("WidgetCannotMoveFormat")
  })

  it("opens the settings window on Enter", async () => {
    await customize()

    await key(tiles()[1], { key: "Enter" })

    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })

  it("removes on Delete with Undo and moves focus to a neighbour", async () => {
    await customize()
    const tile = tiles()[0]
    tile.focus()

    await key(tile, { key: "Delete" })

    expect(useOverviewStore.getState().draft).toHaveLength(2)
    expect(status()).toBe("")
    expect(useToastStore.getState().toasts[0].title).toBe("WidgetRemovedFormat")
    expect(useToastStore.getState().toasts[0].primary?.label).toBe("Undo")
    await settle()
    expect(document.activeElement).toBe(tiles()[0])
  })

  it("announces a keyboard resize", async () => {
    await customize()
    const corner = tiles()[1].querySelector<HTMLElement>('button[aria-label="ResizeWidget"]')

    await key(corner as Element, { key: "ArrowRight" })

    expect(status()).toBe("WidgetResizedFormat")
  })

  const toasts = () => useToastStore.getState().toasts
  beforeEach(() => useToastStore.setState({ toasts: [] }))

  it("claims Alt and an arrow pressed on a control inside a tile, so the page does not navigate", async () => {
    await customize()
    const badge = tiles()[0].querySelector<HTMLElement>('button[aria-label="ConfigureWidget"]') as HTMLElement
    const event = new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, bubbles: true, cancelable: true })

    await act(async () => badge.dispatchEvent(event))

    expect(event.defaultPrevented).toBe(true)
    expect(useOverviewStore.getState().isEditMode).toBe(true)
  })

  it("moves focus to the add slot when the last tile is deleted", async () => {
    await customize()
    useOverviewStore.getState().removeWidget(BOARD.widgets[0].instanceId)
    useOverviewStore.getState().removeWidget(BOARD.widgets[1].instanceId)
    await settle()
    const last = tiles()[0]
    last.focus()

    await key(last, { key: "Delete" })
    await settle()

    expect(document.activeElement).toBe(container.querySelector("[data-add-slot]"))
  })

  it("refuses an Undo offered before Done and takes the toast down", async () => {
    await customize()
    await key(tiles()[0], { key: "Delete" })
    const undo = toasts()[0].primary?.onClick

    await act(async () => useOverviewStore.getState().done())

    expect(toasts().some((t) => t.title === "WidgetRemovedFormat")).toBe(false)
    undo?.()
    expect(useOverviewStore.getState().draft).toHaveLength(2)
  })

  it("removes from the settings window through the same Undo toast and focuses a neighbour", async () => {
    await customize()
    await key(tiles()[1], { key: "Enter" })
    const remove = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent === "Remove")

    await act(async () => remove?.click())
    await settle()

    expect(useOverviewStore.getState().draft).toHaveLength(2)
    expect(toasts()[0].title).toBe("WidgetRemovedFormat")
    await vi.waitFor(() => expect(tiles().includes(document.activeElement as HTMLElement)).toBe(true))
  })

  it("keeps a tile the library just added in the tab order", async () => {
    Element.prototype.scrollIntoView = vi.fn()
    await customize()
    const manifest = lookupManifest("mnemo.deck-spotlight")!
    await act(async () => useOverviewStore.getState().addWidget(manifest))
    await settle()

    const added = container.querySelector<HTMLElement>(`[data-instance-id="${useOverviewStore.getState().draft[3].instanceId}"]`)
    expect(document.activeElement).toBe(added)
    expect(added?.tabIndex).toBe(0)
  })

  it("fills the hint region after it has mounted", async () => {
    serve(200, JSON.stringify(BOARD))
    await render()
    const region = () => container.querySelector("header [role=\"status\"]")
    expect(region()?.textContent).toBe("")

    const enter = [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Customize")
    await act(async () => enter?.click())

    expect(region()?.textContent).toBe("EditingHint")
  })

  it("moves the size choice with the arrow keys and keeps one tab stop", async () => {
    await customize()
    await key(tiles()[1], { key: "Enter" })
    const radios = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] [role="radio"]')]
    expect(radios().filter((r) => r.tabIndex === 0)).toHaveLength(1)
    const checked = radios().findIndex((r) => r.getAttribute("aria-checked") === "true")

    await act(async () => radios()[checked].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })))

    const now = radios().findIndex((r) => r.getAttribute("aria-checked") === "true")
    expect(now).toBe((checked + 1) % radios().length)
    expect(document.activeElement).toBe(radios()[now])
  })
})
