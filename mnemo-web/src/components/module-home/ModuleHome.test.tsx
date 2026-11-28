// @vitest-environment jsdom

/** The header and toolbar every module home shares: what is drawn, and in what order. */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ModuleHomeHeader } from "./ModuleHomeHeader"
import { ModuleHomeToolbar } from "./ModuleHomeToolbar"
import { isModuleHome } from "./is-module-home"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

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

const labels = (parent: ParentNode) =>
  Array.from(parent.querySelectorAll("button")).map((b) => b.getAttribute("aria-label") ?? b.textContent)

async function openMenu(): Promise<void> {
  const trigger = container.querySelector<HTMLElement>("[aria-label='More']")!
  await act(async () => {
    trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: false }))
    trigger.click()
  })
}

describe("ModuleHomeHeader", () => {
  it("draws the title, then secondary buttons, the primary button and the menu in that order", () => {
    act(() =>
      root.render(
        <ModuleHomeHeader
          title="Notes"
          secondary={<button type="button">Browse</button>}
          menuLabel="More"
          menuItems={[{ id: "a", label: "Import", onSelect: () => {} }]}
          primary={{ label: "New page", onSelect: () => {} }}
        />,
      ),
    )
    expect(container.querySelector("h1")?.textContent).toBe("Notes")
    expect(labels(container)).toEqual(["Browse", "New page", "More"])
  })

  it("calls onSelect from the primary button", () => {
    const onSelect = vi.fn()
    act(() => root.render(<ModuleHomeHeader title="Notes" menuLabel="More" primary={{ label: "New page", onSelect }} />))
    act(() => (container.querySelector("button") as HTMLButtonElement).click())
    expect(onSelect).toHaveBeenCalledOnce()
  })

  it("leaves the menu out when it has neither items nor totals", () => {
    act(() => root.render(<ModuleHomeHeader title="Notes" menuLabel="More" primary={{ label: "New page" }} />))
    expect(labels(container)).toEqual(["New page"])
  })

  it("puts the totals under a separator after the items", async () => {
    const onSelect = vi.fn()
    act(() =>
      root.render(
        <ModuleHomeHeader
          title="Notes"
          menuLabel="More"
          menuItems={[
            { id: "folder", label: "New folder", onSelect },
            { id: "import", label: "Import", onSelect: () => {} },
          ]}
          menuFooter={["45 pages", "6 folders"]}
          primary={{ label: "New page" }}
        />,
      ),
    )
    await openMenu()
    const menu = document.querySelector("[role='menu']")!
    const kids = Array.from(menu.children).map((el) => el.getAttribute("role") ?? String(el.hasAttribute("data-menu-footer")))
    expect(kids).toEqual(["menuitem", "menuitem", "separator", "true"])
    expect(Array.from(menu.querySelectorAll("[data-menu-footer] p"), (el) => el.textContent)).toEqual(["45 pages", "6 folders"])
    await act(async () => (menu.querySelector("[role='menuitem']") as HTMLElement).click())
    expect(onSelect).toHaveBeenCalledOnce()
  })

  it("returns focus to the menu button after Escape", async () => {
    act(() =>
      root.render(
        <ModuleHomeHeader
          title="Notes"
          menuLabel="More"
          menuItems={[{ id: "a", label: "Import", opensDialog: true, onSelect: () => {} }]}
          primary={{ label: "New page" }}
        />,
      ),
    )
    const trigger = container.querySelector<HTMLElement>("[aria-label='More']")!
    await openMenu()
    await act(async () => {
      document.querySelector("[role='menu']")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
    expect(document.querySelector("[role='menu']")).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it("skips focus return only after an item that opens a dialog", async () => {
    const field = document.createElement("input")
    document.body.appendChild(field)
    act(() =>
      root.render(
        <ModuleHomeHeader
          title="Notes"
          menuLabel="More"
          menuItems={[
            { id: "dialog", label: "Import", opensDialog: true, onSelect: () => field.focus() },
            { id: "plain", label: "New folder", onSelect: () => {} },
          ]}
          primary={{ label: "New page" }}
        />,
      ),
    )
    const trigger = container.querySelector<HTMLElement>("[aria-label='More']")!
    await openMenu()
    await act(async () => (document.querySelectorAll("[role='menuitem']")[0] as HTMLElement).click())
    expect(document.activeElement).toBe(field)
    await openMenu()
    await act(async () => (document.querySelectorAll("[role='menuitem']")[1] as HTMLElement).click())
    // The menu returns focus after it unmounts, which slow runners reach after the click settles.
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger))
    field.remove()
  })

  it("shows the totals alone without a separator when there are no items", async () => {
    act(() => root.render(<ModuleHomeHeader title="Notes" menuLabel="More" menuFooter={["3 maps", "3 folders"]} primary={{ label: "New" }} />))
    await openMenu()
    expect(document.querySelector("[role='separator']")).toBeNull()
    expect(Array.from(document.querySelectorAll("[data-menu-footer] p"), (el) => el.textContent)).toEqual(["3 maps", "3 folders"])
  })
})

describe("ModuleHomeToolbar", () => {
  const options = [
    { id: "edited", icon: "clock" as const, label: "Edited" },
    { id: "name", icon: "type" as const, label: "Name" },
  ]
  const views = [
    { id: "grid", icon: "common/layout-grid" as const, label: "Grid" },
    { id: "list", icon: "list" as const, label: "List" },
  ]

  it("draws the label on the left, then search, filter, sort and view", () => {
    act(() =>
      root.render(
        <ModuleHomeToolbar
          label="All pages"
          count={4}
          search={{ value: "", onChange: () => {}, placeholder: "Search pages" }}
          filter={<button type="button">Filter</button>}
          sort={{ label: "Sort: Edited", options, value: "edited", onChange: () => {} }}
          view={{ label: "Layout", options: views, value: "grid", onChange: () => {} }}
        />,
      ),
    )
    const row = container.firstElementChild!
    expect(row.firstElementChild?.textContent).toBe("All pages")
    const order = Array.from(row.querySelectorAll("input, button")).map((el) =>
      el.tagName === "INPUT" ? "search" : (el.getAttribute("aria-label") ?? el.textContent),
    )
    expect(order).toEqual(["search", "Filter", "Sort: Edited", "Grid", "List"])
    expect(container.querySelector("input")?.getAttribute("placeholder")).toBe("Search pages")
  })

  it("leaves the view switch out when the home has no views", () => {
    act(() =>
      root.render(
        <ModuleHomeToolbar
          label="All pages"
          search={{ value: "", onChange: () => {}, placeholder: "Search pages" }}
          sort={{ label: "Sort: Edited", options, value: "edited", onChange: () => {} }}
        />,
      ),
    )
    expect(container.querySelector("[role='radio']")).toBeNull()
  })

  it("reports typing and a chosen sort", async () => {
    const onChange = vi.fn()
    const onSort = vi.fn()
    act(() =>
      root.render(
        <ModuleHomeToolbar
          label="All pages"
          search={{ value: "", onChange, placeholder: "Search pages" }}
          sort={{ label: "Sort: Edited", options, value: "edited", onChange: onSort }}
        />,
      ),
    )
    const input = container.querySelector("input") as HTMLInputElement
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "bio")
      input.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(onChange).toHaveBeenCalledWith("bio")
    const trigger = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Sort: Edited")!
    await act(async () => {
      trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: false }))
      trigger.click()
    })
    const item = Array.from(document.querySelectorAll("[role='menuitemradio']")).find((el) => el.textContent === "Name") as HTMLElement
    await act(async () => item.click())
    expect(onSort).toHaveBeenCalledWith("name")
  })

  it("draws an icon beside each sort option", async () => {
    act(() =>
      root.render(
        <ModuleHomeToolbar
          label="All pages"
          search={{ value: "", onChange: () => {}, placeholder: "Search pages" }}
          sort={{ label: "Sort: Edited", options, value: "edited", onChange: () => {} }}
        />,
      ),
    )
    const trigger = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Sort: Edited")!
    await act(async () => {
      trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: false }))
      trigger.click()
    })
    const items = Array.from(document.querySelectorAll("[role='menuitemradio']"))
    expect(items.map((el) => el.querySelectorAll("svg").length > 0)).toEqual([true, true])
  })

  it("announces the current sort as the checked radio item", async () => {
    act(() =>
      root.render(
        <ModuleHomeToolbar
          label="All pages"
          search={{ value: "", onChange: () => {}, placeholder: "Search pages" }}
          sort={{ label: "Sort: Name", options, value: "name", onChange: () => {} }}
        />,
      ),
    )
    const trigger = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Sort: Name")!
    await act(async () => {
      trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: false }))
      trigger.click()
    })
    const checked = Array.from(document.querySelectorAll("[role='menuitemradio']")).map((el) => el.getAttribute("aria-checked"))
    expect(checked).toEqual(["false", "true"])
  })

  it("keeps the icon and text first and puts the check at the right edge of the chosen sort", async () => {
    act(() =>
      root.render(
        <ModuleHomeToolbar
          label="All pages"
          search={{ value: "", onChange: () => {}, placeholder: "Search pages" }}
          sort={{ label: "Sort: Name", options, value: "name", onChange: () => {} }}
        />,
      ),
    )
    const trigger = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Sort: Name")!
    await act(async () => {
      trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: false }))
      trigger.click()
    })
    const rows = Array.from(document.querySelectorAll("[role='menuitemradio']"))
    for (const row of rows) {
      expect(row.firstElementChild?.tagName.toLowerCase()).toBe("svg")
      expect(row.children[1]?.textContent).toBe(row.textContent)
    }
    const slot = (row: Element) => row.lastElementChild!
    expect(slot(rows[0]).querySelector("svg")).toBeNull()
    expect(slot(rows[1]).querySelector("svg")).not.toBeNull()
  })

  it("draws the view switch as a named radio group that arrow keys move through", () => {
    const onChange = vi.fn()
    act(() =>
      root.render(
        <ModuleHomeToolbar
          label="All pages"
          search={{ value: "", onChange: () => {}, placeholder: "Search pages" }}
          sort={{ label: "Sort: Edited", options, value: "edited", onChange: () => {} }}
          view={{ label: "Layout", options: views, value: "grid", onChange }}
        />,
      ),
    )
    const group = container.querySelector("[role='radiogroup']")!
    expect(group.getAttribute("aria-label")).toBe("Layout")
    const radios = Array.from(group.querySelectorAll<HTMLElement>("[role='radio']"))
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false"])
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1])
    act(() => {
      radios[0].focus()
      radios[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(onChange).toHaveBeenCalledWith("list")
    expect(document.activeElement).toBe(radios[1])
  })
})

describe("isModuleHome", () => {
  it.each([
    ["notes", [], true],
    ["flashcards", [], true],
    ["mindmap", [], true],
    ["notes", ["x"], false],
    ["mindmap", ["x"], false],
    ["flashcard-deck", ["x"], false],
    ["settings", [], false],
  ] as const)("%s %j is %s", (key, params, expected) => {
    expect(isModuleHome(key, params)).toBe(expected)
  })
})
