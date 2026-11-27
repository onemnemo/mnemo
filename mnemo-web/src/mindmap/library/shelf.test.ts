import { describe, expect, it } from "vitest"

import type { LibraryFolder } from "@/library/types"

import type { MindmapLibraryEntry } from "../model/document"
import { buildShelf, folderCard, folderNames, recentMaps, resolveFolderId } from "./shelf"

function map(
  id: string,
  options: { folderId?: string | null; nodes?: number; modifiedAt?: string; title?: string } = {},
): MindmapLibraryEntry {
  return {
    document: {
      id,
      title: options.title ?? id,
      modifiedAt: options.modifiedAt,
      elements: Array.from({ length: options.nodes ?? 0 }, (_unused, index) => ({
        id: `${id}-${index}`,
        content: { $type: "text" as const, text: "" },
      })),
    },
    folderId: options.folderId ?? null,
  }
}

/** Root holds "loose"; "work" holds "brief" and nests "deep", which holds "spec". */
const folders: LibraryFolder[] = [
  { id: "work", name: "Work", parentId: null, order: 0 },
  { id: "deep", name: "Deep", parentId: "work", order: 0 },
  { id: "archive", name: "Archive", parentId: null, order: 0 },
]

const entries: MindmapLibraryEntry[] = [
  map("loose", { modifiedAt: "2026-08-01", nodes: 3 }),
  map("brief", { folderId: "work", modifiedAt: "2026-08-05", nodes: 9 }),
  map("spec", { folderId: "deep", modifiedAt: "2026-08-09", nodes: 1 }),
]

describe("buildShelf", () => {
  it("shows the folders and maps filed at the level being viewed", () => {
    const shelf = buildShelf(entries, folders, { folderId: null, sort: "recent", search: "" })

    expect(shelf.folders.map((folder) => folder.id)).toEqual(["archive", "work"])
    expect(shelf.maps.map((entry) => entry.id)).toEqual(["loose"])
    expect(shelf.crumbs).toEqual([])
  })

  it("counts a folder by its whole subtree, not its direct children", () => {
    const shelf = buildShelf(entries, folders, { folderId: null, sort: "recent", search: "" })
    const work = shelf.folders.find((folder) => folder.id === "work")

    expect(work?.mapCount).toBe(2)
  })

  it("dates a folder by the newest map beneath it", () => {
    const shelf = buildShelf(entries, folders, { folderId: null, sort: "recent", search: "" })
    const work = shelf.folders.find((folder) => folder.id === "work")

    expect(work?.modifiedAt).toBe("2026-08-09")
    expect(work?.previews[0]?.id).toBe("spec")
  })

  it("keeps up to four of the newest maps beneath a folder as its album, newest first", () => {
    const many = [
      map("a", { folderId: "work", modifiedAt: "2026-01-01" }),
      map("b", { folderId: "work", modifiedAt: "2026-02-01" }),
      map("c", { folderId: "deep", modifiedAt: "2026-03-01" }),
      map("d", { folderId: "work", modifiedAt: "2026-04-01" }),
    ]
    const stackOf = (list: MindmapLibraryEntry[], id: string) =>
      buildShelf(list, folders, { folderId: null, sort: "recent", search: "" })
        .folders.find((folder) => folder.id === id)
        ?.previews.map((doc) => doc.id)

    expect(stackOf(many, "work")).toEqual(["d", "c", "b", "a"])
    expect(stackOf(many.slice(0, 2), "work")).toEqual(["b", "a"])
    expect(stackOf(many.slice(0, 1), "work")).toEqual(["a"])
    expect(stackOf(many, "archive")).toEqual([])
  })

  it("leaves an empty folder undated rather than dating it now", () => {
    const shelf = buildShelf(entries, folders, { folderId: null, sort: "recent", search: "" })
    const archive = shelf.folders.find((folder) => folder.id === "archive")

    expect(archive?.mapCount).toBe(0)
    expect(archive?.modifiedAt).toBe("")
    expect(archive?.previews).toEqual([])
  })

  it("trails back to the root through every parent", () => {
    const shelf = buildShelf(entries, folders, { folderId: "deep", sort: "recent", search: "" })

    expect(shelf.crumbs).toEqual([
      { id: "work", name: "Work" },
      { id: "deep", name: "Deep" },
    ])
  })

  it("describes one folder as the card the library draws for it", () => {
    const card = folderCard(entries, folders, "deep")

    expect(card?.folder.id).toBe("deep")
    expect(folderCard(entries, folders, "missing")).toBeNull()
  })

  it("sorts maps by the mode asked for", () => {
    const here = entries.map((entry) => ({ ...entry, folderId: null }))

    expect(
      buildShelf(here, folders, { folderId: null, sort: "recent", search: "" }).maps.map((m) => m.id),
    ).toEqual(["spec", "brief", "loose"])
    expect(
      buildShelf(here, folders, { folderId: null, sort: "nodes", search: "" }).maps.map((m) => m.id),
    ).toEqual(["brief", "loose", "spec"])
    expect(
      buildShelf(here, folders, { folderId: null, sort: "name", search: "" }).maps.map((m) => m.id),
    ).toEqual(["brief", "loose", "spec"])
  })

  it("filters both folders and maps by the search", () => {
    const shelf = buildShelf(entries, folders, { folderId: null, sort: "recent", search: "arch" })

    expect(shelf.folders.map((folder) => folder.id)).toEqual(["archive"])
    expect(shelf.maps).toEqual([])
  })

  it("shows a map whose folder is gone at the root instead of nowhere", () => {
    const orphan = [map("stray", { folderId: "deleted-folder" })]
    const shelf = buildShelf(orphan, [], { folderId: null, sort: "recent", search: "" })

    expect(shelf.maps.map((entry) => entry.id)).toEqual(["stray"])
    const stranded = buildShelf(orphan, [], { folderId: "deleted-folder", sort: "recent", search: "" })
    expect(stranded.maps.map((entry) => entry.id)).toEqual(["stray"])
  })

  it("shows a folder whose parent is gone at the root", () => {
    const shelf = buildShelf([], [{ id: "loner", name: "Loner", parentId: "gone", order: 0 }], {
      folderId: null,
      sort: "recent",
      search: "",
    })

    expect(shelf.folders.map((folder) => folder.id)).toEqual(["loner"])
  })
})

describe("resolveFolderId", () => {
  it("falls back to the root when the folder is no longer there", () => {
    expect(resolveFolderId(folders, "work")).toBe("work")
    expect(resolveFolderId(folders, "gone")).toBeNull()
    expect(resolveFolderId(folders, null)).toBeNull()
  })
})

describe("recentMaps", () => {
  it("takes the newest across every folder, not just the root", () => {
    expect(recentMaps(entries, 2).map((entry) => entry.id)).toEqual(["spec", "brief"])
  })
})

describe("folderNames", () => {
  it("names only the maps that are filed somewhere", () => {
    const names = folderNames(entries, folders)

    expect(names.get("brief")).toBe("Work")
    expect(names.has("loose")).toBe(false)
  })
})

describe("folder order and self parents", () => {
  it("lists folders by stored order and then name", () => {
    const ordered: LibraryFolder[] = [
      { id: "z", name: "Zed", parentId: null, order: 0 },
      { id: "a", name: "Alpha", parentId: null, order: 1 },
      { id: "b", name: "Beta", parentId: null, order: 1 },
    ]
    const shelf = buildShelf([], ordered, { folderId: null, sort: "recent", search: "" })
    expect(shelf.folders.map((folder) => folder.id)).toEqual(["z", "a", "b"])
  })

  it("shows a folder that is its own parent at the root", () => {
    const shelf = buildShelf([], [{ id: "loop", name: "Loop", parentId: "loop", order: 0 }], {
      folderId: null,
      sort: "recent",
      search: "",
    })
    expect(shelf.folders.map((folder) => folder.id)).toEqual(["loop"])
  })
})
