import { describe, expect, it } from "vitest"

import { folderLabels, mapTrailCrumbs } from "./trail"

const folders = [
  { id: "a", name: "Science", parentId: null, order: 0 },
  { id: "b", name: "Biology", parentId: "a", order: 0 },
]
const items = [{ id: "m", kind: "map" as const, title: "Cells", folderId: "b", order: 0, parentNoteId: null }]
const base = { folders, items, rootLabel: "Mindmaps", untitled: "Untitled map" }

describe("mapTrailCrumbs", () => {
  it("walks the folders from the root down to the map", () => {
    const crumbs = mapTrailCrumbs({ ...base, mapId: "m", title: "Cells" })
    expect(crumbs.map((crumb) => crumb.label)).toEqual(["Mindmaps", "Science", "Biology", "Cells"])
    expect(crumbs[0].href).toBe("#/mindmap")
    expect(crumbs[3].editable).toBe(true)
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

describe("folderLabels", () => {
  it("shows the path only for folders that share a name", () => {
    const labels = folderLabels([
      { id: "a", name: "Science", parentId: null, order: 0 },
      { id: "b", name: "Notes", parentId: "a", order: 0 },
      { id: "c", name: "Notes", parentId: null, order: 1 },
      { id: "d", name: "Art", parentId: null, order: 2 },
    ])
    expect([labels.get("a"), labels.get("b"), labels.get("c"), labels.get("d")]).toEqual([
      "Science",
      "Science / Notes",
      "Notes",
      "Art",
    ])
  })
})
