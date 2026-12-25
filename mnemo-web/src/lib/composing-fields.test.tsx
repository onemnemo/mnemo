// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DialogHost } from "@/components/shell/DialogHost"
import { Modal } from "@/components/ui/modal"
import { SearchField } from "@/components/ui/search-field"
import { RenameInput } from "@/library/tree/RenameInput"
import { useDialogStore } from "@/stores/dialog"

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

// The Return that confirms a conversion on WebKit. The composition has ended and only the key code shows it.
function press(target: Element, key: string) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
  Object.defineProperty(event, "keyCode", { value: 229 })
  act(() => {
    target.dispatchEvent(event)
  })
}

describe("a key an input method is using", () => {
  it("does not commit or cancel a rename", () => {
    const onCommit = vi.fn()
    const onCancel = vi.fn()
    act(() => root.render(<RenameInput initial="Name" onCommit={onCommit} onCancel={onCancel} />))
    const input = container.querySelector("input")!

    press(input, "Enter")
    press(input, "Escape")

    expect(onCommit).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it("does not submit a search field", () => {
    const onEnter = vi.fn()
    act(() => root.render(<SearchField value="a" onChange={() => {}} onEnter={onEnter} placeholder="Search" />))

    press(container.querySelector("input")!, "Enter")

    expect(onEnter).not.toHaveBeenCalled()
  })

  it("leaves a modal open", () => {
    const onClose = vi.fn()
    act(() =>
      root.render(
        <Modal open onClose={onClose} title="Deck" closeButton={false}>
          <input />
        </Modal>,
      ),
    )

    press(document.querySelector('[role="dialog"] input')!, "Escape")

    expect(onClose).not.toHaveBeenCalled()
  })

  it("neither submits nor closes a prompt", () => {
    act(() => root.render(<DialogHost />))
    act(() => {
      void useDialogStore.getState().prompt({ title: "Name", defaultValue: "a" })
    })
    const input = document.querySelector('[role="dialog"] input')!

    press(input, "Enter")
    press(input, "Escape")

    expect(useDialogStore.getState().queue).toHaveLength(1)
  })
})
