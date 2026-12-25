// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"

import { saveBeforeLeaving } from "@/lib/leaving"
import { typeInto } from "@/test/type-into"

import type { Property, ViewFilter } from "../model/schema"
import { FilterEditor } from "./FilterEditor"
import type { ViewActions } from "./use-view-actions"

it("saves a typed value when the window closes", () => {
  const editFilter = vi.fn()
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  act(() =>
    root.render(
      <FilterEditor
        property={{ id: "note", name: "Note", type: "text" } as Property}
        filter={{ id: "f1", propertyId: "note", condition: "contains" } as ViewFilter}
        actions={{ editFilter } as unknown as ViewActions}
        onClose={vi.fn()}
      />,
    ),
  )
  act(() => typeInto(host.querySelector("input")!, "draft"))
  expect(editFilter).not.toHaveBeenCalled()

  act(() => saveBeforeLeaving())
  expect(editFilter).toHaveBeenCalledExactlyOnceWith("f1", { value: "draft" })

  act(() => root.unmount())
  expect(editFilter).toHaveBeenCalledOnce()
  host.remove()
})
