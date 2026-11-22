/** What a map and a folder offer, in order, with every label resolving against the real bundle. */

import { describe, expect, it, vi } from "vitest"

import { mergedEnglishBundle, resolves } from "@/i18n/test-bundle"
import type { TranslateFn } from "@/i18n/types"

import { folderMenuItems, mapMenuItems, type LibraryMenuEntry } from "./menu-items"

const t: TranslateFn = (_ns, key) => key

function ids(entries: readonly LibraryMenuEntry[]): string[] {
  return entries.map((entry) => entry.id)
}

function item(entries: readonly LibraryMenuEntry[], id: string) {
  const found = entries.find((entry) => entry.id === id)
  expect(found, `no entry ${id}`).toBeDefined()
  expect(found!.kind).toBe("item")
  return found as Extract<LibraryMenuEntry, { kind: "item" }>
}

describe("mapMenuItems", () => {
  const on = { peek: vi.fn(), rename: vi.fn(), duplicate: vi.fn(), export: vi.fn(), remove: vi.fn() }
  const entries = mapMenuItems({ t, on })

  it("offers the peek, rename, duplicate and export, then delete on its own below a rule", () => {
    expect(ids(entries)).toEqual(["peek", "rename", "duplicate", "export", "sep.delete", "delete"])
  })

  it("marks only delete as destructive", () => {
    expect(entries.filter((entry) => entry.kind === "item" && entry.danger).map((entry) => entry.id)).toEqual([
      "delete",
    ])
  })

  it("runs the handler each row was given", () => {
    item(entries, "peek").run()
    item(entries, "rename").run()
    item(entries, "duplicate").run()
    item(entries, "export").run()
    item(entries, "delete").run()
    expect(on.peek).toHaveBeenCalledOnce()
    expect(on.rename).toHaveBeenCalledOnce()
    expect(on.duplicate).toHaveBeenCalledOnce()
    expect(on.export).toHaveBeenCalledOnce()
    expect(on.remove).toHaveBeenCalledOnce()
  })
})

describe("folderMenuItems", () => {
  const on = { rename: vi.fn(), import: vi.fn(), export: vi.fn(), remove: vi.fn() }
  const entries = folderMenuItems({ t, mapCount: 2, on })

  it("offers rename, import and export, then delete below a rule", () => {
    expect(ids(entries)).toEqual(["rename", "import", "export", "sep.delete", "delete"])
    expect(item(entries, "delete").danger).toBe(true)
  })

  it("runs the handler each row was given", () => {
    item(entries, "rename").run()
    item(entries, "import").run()
    item(entries, "export").run()
    item(entries, "delete").run()
    expect(on.rename).toHaveBeenCalledOnce()
    expect(on.import).toHaveBeenCalledOnce()
    expect(on.export).toHaveBeenCalledOnce()
    expect(on.remove).toHaveBeenCalledOnce()
  })

  it("disables export for a folder with no maps under it", () => {
    expect(item(entries, "export").disabled).toBe(false)
    expect(item(folderMenuItems({ t, mapCount: 0, on }), "export").disabled).toBe(true)
  })
})

describe("the labels", () => {
  const bundle = mergedEnglishBundle()
  const handlers = { peek: () => {}, rename: () => {}, duplicate: () => {}, import: () => {}, export: () => {}, remove: () => {} }
  const labels = [...mapMenuItems({ t, on: handlers }), ...folderMenuItems({ t, mapCount: 1, on: handlers })]
    .filter((entry): entry is Extract<LibraryMenuEntry, { kind: "item" }> => entry.kind === "item")
    .map((entry) => entry.label)
    .filter((label) => label !== "PeekOpenInSidePeek")

  it("reads the peek entry from the app strings", () => {
    expect(resolves(bundle, "App", "PeekOpenInSidePeek")).toBe(true)
  })

  it.each([...new Set(labels)])("resolves Mindmap/%s", (key) => {
    expect(resolves(bundle, "Mindmap", key), `Mindmap/${key} is missing`).toBe(true)
  })
})
