/**
 * The board a fresh profile gets, and the two things about it that are easy to lose: the template
 * asks for sizes rather than dictating them, and an entry this build has no widget for is dropped
 * rather than seeded as a tile that cannot render.
 */

import { beforeEach, describe, expect, it } from "vitest"

import { DEFAULT_BOARD_TEMPLATE, seedDefaultLayout } from "./defaults"
import type { ManifestLookup, WidgetManifest } from "./widgets/manifest"

function manifestOf(widgetId: string, supportedSizes: WidgetManifest["supportedSizes"]): WidgetManifest {
  return {
    widgetId,
    ns: "Overview",
    author: "Mnemo",
    category: "study",
    icon: "square-stack",
    supportedSizes,
    defaultSize: supportedSizes[0],
  }
}

// Sized exactly as the template asks, which is the real registry's situation today.
const MANIFESTS: Record<string, WidgetManifest> = {
  "mnemo.today": manifestOf("mnemo.today", [
    { columns: 2, rows: 1 },
    { columns: 4, rows: 1 },
  ]),
  "mnemo.streak": manifestOf("mnemo.streak", [
    { columns: 1, rows: 1 },
    { columns: 2, rows: 1 },
  ]),
  "mnemo.flashcard-memory": manifestOf("mnemo.flashcard-memory", [
    { columns: 1, rows: 1 },
    { columns: 2, rows: 1 },
  ]),
  "mnemo.recent": manifestOf("mnemo.recent", [
    { columns: 2, rows: 1 },
    { columns: 2, rows: 2 },
    { columns: 4, rows: 1 },
  ]),
  "mnemo.recent-notes": manifestOf("mnemo.recent-notes", [
    { columns: 2, rows: 1 },
    { columns: 2, rows: 2 },
  ]),
  "mnemo.forecast": {
    ...manifestOf("mnemo.forecast", [
      { columns: 2, rows: 1 },
      { columns: 4, rows: 1 },
    ]),
    settings: [{ key: "days", labelKey: "SettingDays", type: "range", defaultValue: "7" }],
  },
  "mnemo.activity": manifestOf("mnemo.activity", [
    { columns: 2, rows: 1 },
    { columns: 2, rows: 2 },
  ]),
}

const lookup: ManifestLookup = (widgetId) => MANIFESTS[widgetId]

let ids = 0
const nextId = (): string => `instance-${++ids}`

beforeEach(() => {
  ids = 0
})

describe("seedDefaultLayout", () => {
  it("seeds the template's tiles at its own coordinates and order", () => {
    const seeded = seedDefaultLayout(lookup, nextId)

    expect(seeded).toMatchObject({ schemaVersion: 3, profileId: "default" })
    expect(
      seeded.widgets.map((w) => [w.instanceId, w.widgetId, w.size.columns, w.size.rows, w.column, w.row, w.order]),
    ).toEqual([
      ["instance-1", "mnemo.recent", 4, 1, 0, 0, 0],
      ["instance-2", "mnemo.today", 4, 1, 0, 1, 1],
      ["instance-3", "mnemo.streak", 1, 1, 0, 2, 2],
      ["instance-4", "mnemo.flashcard-memory", 1, 1, 1, 2, 3],
      ["instance-5", "mnemo.forecast", 2, 1, 2, 2, 4],
      ["instance-6", "mnemo.activity", 2, 1, 0, 3, 5],
      ["instance-7", "mnemo.recent-notes", 2, 1, 2, 3, 6],
    ])
    expect(seeded.widgets.find((w) => w.widgetId === "mnemo.forecast")?.settings).toEqual({ days: "7" })
  })

  it("places the tiles rather than leaving them unassigned", () => {
    // -1 is what a freshly added widget carries; a seeded board is placed before the engine runs.
    const seeded = seedDefaultLayout(lookup, nextId)

    expect(seeded.widgets.map((w) => [w.column, w.row])).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 2],
      [2, 2],
      [0, 3],
      [2, 3],
    ])
  })

  it("snaps a template size the manifest no longer offers", () => {
    // recent asks for 4x1. Offer 3x1 and 1x2 instead: 3x1 is one column away and in the same row,
    // so it wins.
    const narrowed: ManifestLookup = (widgetId) =>
      widgetId === "mnemo.recent"
        ? manifestOf("mnemo.recent", [
            { columns: 3, rows: 1 },
            { columns: 1, rows: 2 },
          ])
        : MANIFESTS[widgetId]

    const recent = seedDefaultLayout(narrowed, nextId).widgets.find((w) => w.widgetId === "mnemo.recent")

    expect(recent?.size).toEqual({ columns: 3, rows: 1 })
  })

  it("drops an entry this build has no widget for, and closes the gap in order", () => {
    const withoutRecent: ManifestLookup = (widgetId) =>
      widgetId === "mnemo.recent" ? undefined : MANIFESTS[widgetId]

    const seeded = seedDefaultLayout(withoutRecent, nextId)

    expect(seeded.widgets.map((w) => w.widgetId)).toEqual([
      "mnemo.today",
      "mnemo.streak",
      "mnemo.flashcard-memory",
      "mnemo.forecast",
      "mnemo.activity",
      "mnemo.recent-notes",
    ])
    // Order is position among the widgets that seeded, not the template index, so nothing has to
    // cope with a hole at 0.
    expect(seeded.widgets.map((w) => w.order)).toEqual([0, 1, 2, 3, 4, 5])
  })

  it("seeds nothing at all when no widget is registered", () => {
    expect(seedDefaultLayout(() => undefined, nextId)).toEqual({
      schemaVersion: 3,
      profileId: "default",
      widgets: [],
    })
  })

  it("gives every tile its own instance id", () => {
    const seeded = seedDefaultLayout(lookup, nextId)

    expect(new Set(seeded.widgets.map((w) => w.instanceId)).size).toBe(DEFAULT_BOARD_TEMPLATE.length)
  })
})
