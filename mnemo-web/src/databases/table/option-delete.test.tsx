// @vitest-environment jsdom

import { act } from "react"
import { afterEach, beforeEach, expect, it } from "vitest"

import { useToastStore } from "@/stores/toast"

import { beginEntry } from "../history"
import { button, click, menuItem, pointer, rowDto, settle, ViewHarness } from "../layout/view-test-support"

const STAMP = "2026-12-05T09:00:00.0000000+00:00"
const properties = (deleted: boolean) => [
  { id: "title", name: "Name", type: "title" },
  { id: "kind", name: "Kind", type: "select", config: { options: [{ id: "o1", name: "Novel", deleted }] } },
]

let harness: ViewHarness

/** Another edit that is recorded while the delete is on its way. */
function recordOtherEdit() {
  const recorder = beginEntry("db", "Title")
  recorder.add({ kind: "cells", cells: [], titles: [{ noteId: "r1", before: "Old", after: "Row 1" }] })
  recorder.finish()
}

beforeEach(() => {
  harness = new ViewHarness()
  useToastStore.setState({ toasts: [] })
})

afterEach(() => harness.dispose())

/** `previous` is what the host says the delete replaced. */
async function deleteOption(previous?: object) {
  harness.mount([{ id: "v1", name: "All", layout: "table", order: "a" }], { props: properties(false), rows: [rowDto(1)] })
  harness.override = (url, method, body) => {
    if (method !== "PUT" || !url.endsWith("/options/o1")) return undefined
    recordOtherEdit()
    return { ...harness.dto, properties: properties((body.set as { deleted: boolean }).deleted), updatedAt: STAMP, previous }
  }

  const cell = harness.host.querySelector<HTMLElement>('[data-row-id="r1"] [data-column-id="kind"]')!
  act(() => {
    cell.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }))
  })
  click(cell, { detail: 1 })
  await settle()
  pointer(button("Edit option")!, "pointerdown", { pointerType: "mouse" })
  act(() => menuItem("Delete")!.click())
  await settle()
}

async function pressUndo() {
  act(() => useToastStore.getState().toasts.at(-1)!.primary!.onClick())
  await settle()
}

it("brings the option back when the host had nothing to restore", async () => {
  await deleteOption()
  await pressUndo()

  expect(harness.writesTo(/\/options\/o1$/).map((call) => call.body)).toEqual([{ set: { deleted: true } }, { set: { deleted: false } }])
  expect(harness.writesTo(/\/cells\/batch$/)).toEqual([])
})

it("undoes the delete and not an edit made while it was sent", async () => {
  await deleteOption({ options: [{ propertyId: "kind", optionId: "o1", fields: { deleted: null } }] })
  await pressUndo()

  expect(harness.writesTo(/\/schema\/restore$/).map((call) => call.body)).toEqual([
    { changes: [{ kind: "option", propertyId: "kind", optionId: "o1", expect: { deleted: true }, set: {}, clear: ["deleted"] }] },
  ])
  expect(harness.writesTo(/\/cells\/batch$/)).toEqual([])
})
