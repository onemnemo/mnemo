// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"

import type { Property } from "../model/schema"
import { BulkEditMenu } from "./BulkEditMenu"

it("leaves out properties that cannot be edited", () => {
  const property = (type: string) => ({ id: type, name: type, type }) as Property
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  act(() =>
    root.render(
      <BulkEditMenu id="edit" properties={["text", "check", "created", "edited", "from-a-newer-version"].map(property)} disabled={false} onPick={vi.fn()} />,
    ),
  )
  act(() => {
    host.querySelector("button")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }))
  })

  expect([...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent)).toEqual(["text", "check"])

  act(() => root.unmount())
  host.remove()
})
