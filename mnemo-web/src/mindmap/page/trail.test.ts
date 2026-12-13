import { describe, expect, it } from "vitest"

import { mapTrailCrumbs } from "./trail"

const folders = [
  { id: "a", name: "Science", parentId: null, order: 0 },
  { id: "b", name: "Biology", parentId: "a", order: 0 },
]
const items = [{ id: "m", kind: "map" as const, title: "Cells", folderId: "b", order: 0, parentNoteId: null }]
const base = { folders, items, rootLabel: "Mindmaps", untitled: "Untitled map" }

describe("mapTrailCrumbs", () => {
  it("walks the folders down to the map", () => {
    const crumbs = mapTrailCrumbs({ ...base, mapId: "m", title: "Cells" })
    expect(crumbs.map((crumb) => crumb.label)).toEqual(["Mindmaps", "Science", "Biology", "Cells"])
    expect(crumbs[3].editable).toBe(true)
  })

  it("opens the library at the root or at a folder", () => {
    const opened: Array<string | null> = []
    const crumbs = mapTrailCrumbs({ ...base, mapId: "m", title: "Cells", openFolder: (id) => opened.push(id) })
    crumbs[0].onSelect?.()
    crumbs[2].onSelect?.()
    expect(opened).toEqual([null, "b"])
    expect(crumbs[3].onSelect).toBeUndefined()
  })

  it("names a blank title and stops at a folder loop", () => {
    const loop = [
      { id: "a", name: "A", parentId: "b", order: 0 },
      { id: "b", name: "B", parentId: "a", order: 0 },
    ]
    const crumbs = mapTrailCrumbs({
      ...base,
      folders: loop,
      items: [{ ...items[0], folderId: "a" }],
      mapId: "m",
      title: " ",
    })
    expect(crumbs.map((crumb) => crumb.label)).toEqual(["Mindmaps", "B", "A", "Untitled map"])
  })

  it("is the module alone with no map", () => {
    expect(mapTrailCrumbs({ ...base, mapId: undefined, title: undefined })).toHaveLength(1)
  })
})
