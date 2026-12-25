// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { Dialog } from "radix-ui"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { holdFocusReturn, useFocusReturn } from "./return-focus"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
let before: HTMLButtonElement
let trigger: HTMLButtonElement

beforeEach(() => {
  container = document.createElement("div")
  before = document.createElement("button")
  trigger = document.createElement("button")
  trigger.id = "trigger"
  document.body.append(before, trigger, container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})

function menu(id: string, labelledby: string): HTMLElement {
  const node = document.createElement("div")
  node.setAttribute("role", "menu")
  node.setAttribute("aria-labelledby", labelledby)
  node.innerHTML = `<div role="menuitem" tabindex="-1" id="${id}">Item</div>`
  document.body.appendChild(node)
  return node
}

const item = (id: string) => document.getElementById(id)!

function Panel({ field = false }: { field?: boolean }) {
  const focusReturn = useFocusReturn()
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Content aria-describedby={undefined} {...focusReturn}>
          <Dialog.Title>Title</Dialog.Title>
          {field ? <input autoFocus /> : <button>Inside</button>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

async function openAndClose(panel = <Panel />): Promise<void> {
  await act(async () => root.render(<StrictMode>{panel}</StrictMode>))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  expect(document.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true)
  await act(async () => root.render(null))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
}

describe("a dialog without a trigger", () => {
  it("gives focus back to the button that opened it", async () => {
    trigger.focus()
    await openAndClose()
    expect(document.activeElement).toBe(trigger)
  })

  it("does so when a field in it takes the focus itself", async () => {
    trigger.focus()
    await openAndClose(<Panel field />)
    expect(document.activeElement).toBe(trigger)
  })

  it("gives focus to the button of the menu that opened it, which a press never focused", async () => {
    before.focus()
    const node = menu("item", "trigger")
    item("item").focus()
    node.remove()
    await openAndClose()
    expect(document.activeElement).toBe(trigger)
  })
})

describe("holding the place", () => {
  it("follows a submenu out to the button of the outer menu", () => {
    before.focus()
    const outer = menu("sub", "trigger")
    const inner = menu("item", "sub")
    item("item").focus()
    const giveBack = holdFocusReturn(null)
    outer.remove()
    inner.remove()
    giveBack()
    expect(document.activeElement).toBe(trigger)
  })

  it("does not reach past a press on the page to a field the user had left", () => {
    before.focus()
    before.blur()
    const context = menu("item", "")
    item("item").focus()
    const giveBack = holdFocusReturn(null)
    context.remove()
    giveBack()
    expect(document.activeElement).toBe(document.body)
  })

  it("returns to an option of a list that stays on the page", () => {
    const list = document.createElement("div")
    list.setAttribute("role", "listbox")
    list.innerHTML = '<div role="option" tabindex="0" id="mask">Mask</div>'
    document.body.appendChild(list)
    before.focus()
    item("mask").focus()
    const giveBack = holdFocusReturn(null)
    item("mask").blur()
    giveBack()
    expect(document.activeElement).toBe(item("mask"))
  })

  it("goes to the place before when the button is gone too", () => {
    before.focus()
    trigger.focus()
    const giveBack = holdFocusReturn(null)
    trigger.remove()
    giveBack()
    expect(document.activeElement).toBe(before)
  })
})
