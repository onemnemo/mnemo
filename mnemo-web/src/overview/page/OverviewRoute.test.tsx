// @vitest-environment jsdom

/**
 * The three load outcomes, asserted where they finally become visible.
 *
 * `api.test.ts` proves the three are distinguishable on the wire and `store.test.ts` proves the
 * store refuses to write in the wrong one. This is the join: the page is the only place that can
 * get the wiring backwards while both of those stay green, and the failure it would produce, a
 * starter board written over a board that merely failed to read, is silent and permanent.
 */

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

/**
 * Answers every GET with the same body; records the PUTs so a save can be counted, not guessed.
 *
 * `persistWrites` makes it behave like the endpoint rather than like a fixture: a PUT becomes what
 * the next GET returns. Tests about what happens *after* a write need that, because a stub that
 * keeps answering "this profile has never saved a board" to a profile that just saved one is
 * describing a server that does not exist.
 */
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

// No retries: a failed load has to reach the page on the first answer, or the test is measuring
// React Query's backoff instead of the page.
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

function withClient(node: ReactNode, client: QueryClient): ReactNode {
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>
}

/**
 * Drains the task queue.
 *
 * A single flush is not enough: the fetch resolves, then the query notifies, then an effect mirrors
 * it into the store, and a seed adds a write and a refetch on top of that. Each hop is its own
 * turn, so this pumps until the page stops producing work.
 */
async function settle(turns = 8): Promise<void> {
  for (let turn = 0; turn < turns; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

/**
 * Mounts and lets every queued promise settle, which is when the query has reached the store.
 *
 * `strict` is off only where StrictMode's replay would drown out what is being measured. It
 * deliberately re-runs mount effects against the render that produced them, so an effect that
 * reads a value the previous pass has since changed still sees the old one. That is a faithful
 * model of development, and a poor model of a real remount, which re-renders first.
 */
async function render(client: QueryClient = newClient(), strict = true): Promise<void> {
  // The page bar is mounted by the shell, not by the route, so the tests stand one up for the
  // route's actions to land in.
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
  // The board measures itself on mount. The default no-op ResizeObserver never firing is the right
  // stand-in here: the hook is specified to hold its bucket until something reports a usable width.
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  // The store is a module singleton, so a test that left a board behind would seed the next one's
  // starting state.
  act(() => useOverviewStore.getState().leaveOverview())
  act(() => useToastStore.setState({ toasts: [] }))
  vi.unstubAllGlobals()
})

describe("OverviewRoute", () => {
  it("seeds the starter board and saves it exactly once when the profile never saved one", async () => {
    serve(200, "null")
    await render()

    expect(saves()).toHaveLength(1)
    const layout = saves()[0].body as OverviewLayoutDto
    expect(layout.widgets.map((widget) => widget.widgetId)).toEqual([
      "mnemo.recent",
      "mnemo.today",
      "mnemo.streak",
      "mnemo.flashcard-memory",
      "mnemo.forecast",
      "mnemo.activity",
      "mnemo.recent-notes",
    ])
    // The template's coordinates are literal placements, not -1, so the board is placed before the
    // engine ever runs and both apps agree on what first run produced.
    expect(layout.widgets.map((widget) => [widget.column, widget.row])).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 2],
      [2, 2],
      [0, 3],
      [2, 3],
    ])
    expect(container.querySelectorAll("[data-slot=skeleton]").length).toBeGreaterThan(0)
  })

  it("seeds once across a visit that leaves Overview and comes back", async () => {
    // Leaving and returning re-runs the mount against a cache that still remembers the load. If
    // what it remembers is the never-saved answer, the second visit seeds a second starter board
    // and writes it over the first, with different instance ids. The seeded board is published as
    // the write goes out precisely so the cache stops saying "never saved" the moment it stops
    // being true.
    serve(200, "null", true)
    const client = newClient()

    await render(client, false)
    expect(saves()).toHaveLength(1)

    // A real remount, not a re-render: root.render on a live root updates in place and never runs
    // a mount effect again, which is exactly the thing under test.
    act(() => root.unmount())
    act(() => useOverviewStore.getState().leaveOverview())
    root = createRoot(container)
    await render(client, false)

    expect(saves()).toHaveLength(1)
    expect(useOverviewStore.getState().draft).toHaveLength(7)
  })

  it("renders the error state, not the empty state, and saves nothing when the board cannot be read", async () => {
    serve(500, JSON.stringify({ error: "overview_layout_unreadable", message: "Corrupt payload." }))
    await render()

    expect(container.textContent).toContain("LayoutLoadFailed")
    // The desktop routes this through the empty state, whose action ends in a one-widget board
    // written over the one that failed to read. Both halves of that have to be absent.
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

  it("renders an unknown widget id as a removable placeholder rather than dropping the tile", async () => {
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

    // The raw id, because there is no manifest to localize a name from and the id is the only
    // thing that names the missing extension.
    expect(container.textContent).toContain("acme.not-installed")
    expect(container.textContent).toContain("WidgetUnavailable")

    // Remove is the one control that renders outside edit mode; without it the tile could only be
    // deleted from a mode that has not been built yet.
    const remove = container.querySelector('button[aria-label="RemoveWidget"]')
    expect(remove).not.toBeNull()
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
    // A load is not a change. Reading a board and immediately writing it back would make every
    // visit a write, and would overwrite a board the user edited on the desktop meanwhile.
    expect(saves()).toHaveLength(0)
  })
})

/**
 * Edit mode, asserted through the page rather than the store.
 *
 * `store.test.ts` already holds the whole transition table, so what is left to get wrong is the
 * wiring: a chip that calls nothing, a Done that is not the store's Done, an Escape nobody
 * listens for. Each of those leaves every store test green and the feature broken.
 */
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

  // Trimmed, because an inlined icon leaves whitespace text nodes beside the label.
  const label = (node: Element) => node.textContent?.trim() ?? ""
  const resizer = () => container.querySelector<HTMLButtonElement>('button[aria-label="ResizeWidget"]')
  const settings = () => container.querySelector<HTMLButtonElement>('button[aria-label="ConfigureWidget"]')
  // The corner is the keyboard route to a size as well: each arrow steps to the next one.
  async function resizeBy(key: string, times = 1): Promise<void> {
    for (let step = 0; step < times; step++) {
      await act(async () => {
        resizer()?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
      })
    }
  }
  const button = (text: string) => [...container.querySelectorAll("button")].find((b) => label(b) === text)
  // The remove x carries no text; its accessible name is the only thing that names it.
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
    // Every widget opens its settings window, whether or not it has options of its own.
    expect(settings()).not.toBeNull()
    expect(container.textContent).not.toMatch(/\d×\d/)

    // Editing a board is not saving it. Nothing is owed until Done.
    expect(saves()).toHaveLength(0)
  })

  it("makes widget content inert so a click meant for the tile cannot reach a row inside it", async () => {
    await customize()
    expect(container.querySelector("[inert]")).not.toBeNull()
  })

  it("persists exactly the resized board on Done", async () => {
    await customize()
    // 1x2 steps to 2x1 and then to 2x2.
    await resizeBy("ArrowRight", 2)
    expect(saves()).toHaveLength(0)

    await act(async () => button("Done")?.click())

    expect(saves()).toHaveLength(1)
    const layout = saves()[0].body as OverviewLayoutDto
    expect(layout.widgets).toHaveLength(1)
    expect(layout.widgets[0].size).toEqual({ columns: 2, rows: 2 })
    // The rest of the row is untouched: Done writes the board that was edited, not a new one.
    expect(layout.widgets[0].instanceId).toBe(STORED.widgets[0].instanceId)
    expect(layout.widgets[0].column).toBe(0)
    // The stored row had a gap, and the board is settled to the dense pack when editing begins.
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

    // Byte for byte, on the DTO rather than on pixels: the resize and the removal revert together,
    // because Cancel throws the whole draft away rather than undoing steps.
    expect(buildLayout(useOverviewStore.getState())).toEqual(STORED)
    expect(saves()).toHaveLength(0)
    expect(container.textContent).not.toContain("EditingHint")
  })

  it("keeps the board on screen when the last tile is removed, so there is somewhere to add one back", async () => {
    await customize()
    await act(async () => removeTile()?.click())

    // The desktop hides the empty state in edit mode for this reason. Showing it here would replace
    // the drop grid with a call to action whose own button is the one that opens the library.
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

/** The keyboard route through customize mode: focus, move, settings, remove and what is announced. */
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

  it("removes on Delete with Undo, left to the toast to say, and moves focus to a neighbour", async () => {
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
    expect(tiles().includes(document.activeElement as HTMLElement)).toBe(true)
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
