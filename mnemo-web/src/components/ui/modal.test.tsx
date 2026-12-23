// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { DialogHost } from "@/components/shell/DialogHost"
import { isPageCovered } from "@/lib/modal"
import { Z_LAYERS } from "@/lib/z-layers"
import { useDialogStore } from "@/stores/dialog"

import { Modal } from "./modal"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  useDialogStore.setState({ queue: [] })
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe("Modal focus", () => {
  it("moves focus to its first control on open, and back to the opener on close", () => {
    const opener = document.createElement("button")
    document.body.appendChild(opener)
    opener.focus()

    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => {}} title="Export" closeLabel="Close">
            <input aria-label="Name" />
          </Modal>
        </StrictMode>,
      ),
    )
    expect((document.activeElement as HTMLElement | null)?.getAttribute("aria-label")).toBe("Close")

    act(() => root.render(null))
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  const dialog = (
    <StrictMode>
      <Modal open onClose={() => {}} title="Export" closeLabel="Close">
        <input aria-label="Name" autoFocus />
      </Modal>
    </StrictMode>
  )

  it("gives focus to the menu's button when the item that opened it is gone", () => {
    const button = document.createElement("button")
    const menu = document.createElement("div")
    menu.setAttribute("role", "menu")
    menu.innerHTML = '<div role="menuitem" tabindex="-1">Export</div>'
    document.body.append(button, menu)
    button.focus()
    menu.querySelector<HTMLElement>('[role="menuitem"]')!.focus()
    menu.remove()
    expect(document.activeElement).toBe(document.body)

    act(() => root.render(dialog))
    act(() => root.render(null))
    expect(document.activeElement).toBe(button)
    button.remove()
  })

  it("leaves focus to a page that took it as the dialog closed", () => {
    const [button, page] = [document.createElement("button"), document.createElement("input")]
    document.body.append(button, page)
    button.focus()
    act(() => root.render(dialog))
    page.focus()
    act(() => root.render(null))
    expect(document.activeElement).toBe(page)
    button.remove()
    page.remove()
  })

  it("leaves a field alone that the user had clicked away from", () => {
    const field = document.createElement("input")
    document.body.appendChild(field)
    field.focus()
    field.blur()
    act(() => root.render(<Modal open onClose={() => {}} title="Export" closeLabel="Close">text</Modal>))
    act(() => root.render(null))
    expect(document.activeElement).toBe(document.body)
    field.remove()
  })

  it("takes focus itself when it has nothing to give it to", () => {
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => {}} title="Export" closeLabel="Close">
            plain text
          </Modal>
        </StrictMode>,
      ),
    )
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog?.contains(document.activeElement)).toBe(true)
  })
})

it("tells the page behind it while it is open", () => {
  const show = (open: boolean) =>
    act(() =>
      root.render(
        <StrictMode>
          <Modal open={open} onClose={() => {}} title="Export" closeLabel="Close">
            content
          </Modal>
        </StrictMode>,
      ),
    )
  expect(isPageCovered()).toBe(false)
  show(true)
  expect(isPageCovered()).toBe(true)
  show(false)
  expect(isPageCovered()).toBe(false)
  show(true)
  act(() => root.render(null))
  expect(isPageCovered()).toBe(false)
})

describe("Modal stacking", () => {
  it("sits at the layer the shared order gives it", () => {
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => {}} title="Export" closeLabel="Close">
            content
          </Modal>
        </StrictMode>,
      ),
    )

    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog, "the modal did not mount").not.toBeNull()
    expect((dialog!.parentElement as HTMLElement).style.zIndex).toBe(String(Z_LAYERS.modal))
  })
})

describe("Modal focus", () => {
  function press(key: string, shiftKey = false) {
    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }))
    })
  }

  it("wraps Tab around its own controls", () => {
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => {}} title="Export" closeLabel="Close">
            <button type="button">First</button>
            <button type="button">Last</button>
          </Modal>
        </StrictMode>,
      ),
    )

    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
    const first = buttons[0]
    const last = buttons[buttons.length - 1]

    act(() => last.focus())
    press("Tab")
    expect(document.activeElement).toBe(first)

    press("Tab", true)
    expect(document.activeElement).toBe(last)
  })

  it("gives focus back to whatever opened it", () => {
    const opener = document.createElement("button")
    document.body.appendChild(opener)
    opener.focus()

    function Host({ open }: { open: boolean }) {
      return (
        <Modal open={open} onClose={() => {}} title="Export" closeLabel="Close">
          <button type="button">Inside</button>
        </Modal>
      )
    }

    act(() => root.render(<StrictMode><Host open /></StrictMode>))
    act(() => document.querySelector<HTMLButtonElement>('[role="dialog"] button')?.focus())
    expect(document.activeElement).not.toBe(opener)

    act(() => root.render(<StrictMode><Host open={false} /></StrictMode>))
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })
})

describe("Modal escape", () => {
  function escape() {
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
  }

  it("closes on Escape", () => {
    let closed = 0
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => (closed += 1)} title="Export" closeLabel="Close">
            content
          </Modal>
        </StrictMode>,
      ),
    )

    escape()
    expect(closed).toBe(1)
  })

  it("leaves the press to a menu opened from inside it", () => {
    let closed = 0
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => (closed += 1)} title="Export" closeLabel="Close">
            content
          </Modal>
        </StrictMode>,
      ),
    )

    const menu = document.createElement("div")
    menu.setAttribute("role", "menu")
    document.body.appendChild(menu)
    escape()
    expect(closed).toBe(0)

    menu.toggleAttribute("data-hidden", true)
    escape()
    expect(closed).toBe(1)
    menu.remove()
  })

  // The note editor keeps its slash menu mounted while hidden, and a hidden layer is not open.
  it("ignores a layer elsewhere in the document that is not visible", () => {
    let closed = 0
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => (closed += 1)} title="Export" closeLabel="Close">
            content
          </Modal>
        </StrictMode>,
      ),
    )

    const listbox = document.createElement("div")
    listbox.setAttribute("role", "listbox")
    let visible = false
    listbox.checkVisibility = () => visible
    document.body.appendChild(listbox)

    escape()
    expect(closed).toBe(1)

    visible = true
    escape()
    expect(closed).toBe(1)

    listbox.remove()
  })

  // The mind map keeps its zoom menu and panels mounted while closed, inert and faded out.
  it("ignores a closed panel that stays mounted and inert", () => {
    let closed = 0
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => (closed += 1)} title="Export" closeLabel="Close">
            content
          </Modal>
        </StrictMode>,
      ),
    )

    const panel = document.createElement("div")
    panel.setAttribute("role", "dialog")
    document.body.appendChild(panel)
    escape()
    expect(closed).toBe(0)

    panel.toggleAttribute("inert", true)
    escape()
    expect(closed).toBe(1)
    panel.remove()
  })

  it("lets a queued confirmation consume Escape without closing the modal underneath", async () => {
    let closed = 0
    let answer: boolean | undefined
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => (closed += 1)} title="Restore" closeLabel="Close">
            content
          </Modal>
          <DialogHost />
        </StrictMode>,
      ),
    )

    act(() => {
      void useDialogStore.getState().confirm({ title: "Replace everything?" }).then((value) => {
        answer = value
      })
    })
    escape()
    await act(async () => Promise.resolve())

    expect(answer).toBe(false)
    expect(closed).toBe(0)
    expect(document.querySelector('[aria-label="Restore"]')).not.toBeNull()
  })

  it("closes only the dialog opened last when two modals are open", () => {
    let closedFirst = 0
    let closedSecond = 0
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => (closedFirst += 1)} title="First" closeLabel="Close">
            first
          </Modal>
          <Modal open onClose={() => (closedSecond += 1)} title="Second" closeLabel="Close">
            second
          </Modal>
        </StrictMode>,
      ),
    )

    escape()

    expect(closedSecond).toBe(1)
    expect(closedFirst).toBe(0)
  })
})

describe("Modal dismissal options", () => {
  function wash(): HTMLElement {
    return document.querySelector('[role="dialog"]')!.previousElementSibling as HTMLElement
  }

  it("closes on a wash click by default", () => {
    let closed = 0
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => (closed += 1)} title="Export" closeLabel="Close">
            content
          </Modal>
        </StrictMode>,
      ),
    )

    act(() => wash().click())
    expect(closed).toBe(1)
  })

  it("leaves the wash inert when backdrop dismissal is off", () => {
    let closed = 0
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => (closed += 1)} title="Export" closeLabel="Close" dismissOnBackdrop={false}>
            content
          </Modal>
        </StrictMode>,
      ),
    )

    act(() => wash().click())
    expect(closed).toBe(0)
  })

  it("leaves the close button out of the header when told to", () => {
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => {}} title="Export" closeButton={false}>
            content
          </Modal>
        </StrictMode>,
      ),
    )

    expect(document.querySelector('[role="dialog"] header button')).toBeNull()
  })

  it("puts the eyebrow in the header, above the title", () => {
    act(() =>
      root.render(
        <StrictMode>
          <Modal open onClose={() => {}} title="Export" closeLabel="Close" eyebrow={<span data-eyebrow>Beta</span>}>
            content
          </Modal>
        </StrictMode>,
      ),
    )

    const eyebrow = document.querySelector("[data-eyebrow]")!
    const title = document.querySelector('[role="dialog"] h2')!
    expect(document.querySelector('[role="dialog"] header')!.contains(eyebrow)).toBe(true)
    expect(eyebrow.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe("Modal suspended", () => {
  function escape() {
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    })
  }

  it("hides, ignores Escape and clicks while suspended, then comes back", () => {
    let closed = 0
    function Host({ suspended }: { suspended: boolean }) {
      return (
        <Modal open onClose={() => (closed += 1)} title="Export" closeLabel="Close" suspended={suspended}>
          content
        </Modal>
      )
    }

    act(() => root.render(<StrictMode><Host suspended /></StrictMode>))
    const wrapper = document.querySelector('[role="dialog"]')!.parentElement as HTMLElement
    expect(wrapper.getAttribute("aria-hidden")).toBe("true")
    expect(wrapper.style.opacity).toBe("0")
    expect(wrapper.style.pointerEvents).toBe("none")
    escape()
    expect(closed).toBe(0)

    act(() => root.render(<StrictMode><Host suspended={false} /></StrictMode>))
    expect(wrapper.getAttribute("aria-hidden")).toBeNull()
    expect(wrapper.style.opacity).toBe("")
    expect(wrapper.style.pointerEvents).toBe("")
    escape()
    expect(closed).toBe(1)
  })

  it("restores focus to the control that had it after suspension", async () => {
    function Host({ suspended }: { suspended: boolean }) {
      return (
        <Modal open onClose={() => {}} title="Export" closeLabel="Close" suspended={suspended}>
          <button type="button">Inside</button>
        </Modal>
      )
    }

    act(() => root.render(<StrictMode><Host suspended={false} /></StrictMode>))
    const inside = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (button) => button.textContent === "Inside",
    )!
    act(() => inside.focus())

    act(() => root.render(<StrictMode><Host suspended /></StrictMode>))
    act(() => inside.blur())
    expect(document.activeElement).toBe(document.body)

    act(() => root.render(<StrictMode><Host suspended={false} /></StrictMode>))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(document.activeElement).toBe(inside)
  })
})
