// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from "vitest"

import { useTransfer } from "@/flashcards/transfer/store"
import { useMindmapTransfer } from "@/mindmap/transfer/store"
import { useNoteTransfer } from "@/notes/transfer/store"

import { importDropped, kindOfDrop } from "./transfer"
import type { LibraryFolder } from "./types"

const file = (name: string) => new File(["x"], name)
const directory = { isDirectory: true, name: "Vault" } as FileSystemEntry

beforeEach(() => {
  useNoteTransfer.getState().close()
  useTransfer.getState().close()
  useMindmapTransfer.getState().close()
})

describe("files dropped on the sidebar", () => {
  it("sends the drop to the kind on screen when it reads every file", () => {
    expect(kindOfDrop([file("a.md"), directory], "note")).toBe("note")
    expect(kindOfDrop([file("a.csv")], "note")).toBe("note")
    expect(kindOfDrop([file("a.APKG"), file("b.csv")], "deck")).toBe("deck")
    expect(kindOfDrop([file("a.mnemo")], "map")).toBe("map")
    expect(kindOfDrop([file("a.tsv")], "note")).toBe("note")
  })

  it("sends the drop to the import for all when the kind on screen cannot read a file", () => {
    expect(kindOfDrop([file("a.md")], "deck")).toBe("all")
    expect(kindOfDrop([directory], "deck")).toBe("all")
    expect(kindOfDrop([file("a.mnemo"), file("b.apkg")], "map")).toBe("all")
    expect(kindOfDrop([file("a.apkg")], "note")).toBe("all")
    expect(kindOfDrop([file("a.md")], "all")).toBe("all")
    expect(kindOfDrop([file("a.tsv")], "deck")).toBe("all")
  })

  it("opens the importer with the files and the folder they were dropped on", () => {
    const folders: LibraryFolder[] = [
      { id: "a", name: "Biology", parentId: null, order: 0 },
      { id: "b", name: "Lectures", parentId: "a", order: 0 },
    ]
    const deck = file("cells.apkg")
    importDropped([deck], folders[1], folders, "deck")
    expect(useTransfer.getState().target).toMatchObject({
      direction: "import",
      destination: { folderId: "b", label: "Biology / Lectures" },
      dropped: [deck],
    })
    const page = file("page.md")
    importDropped([page, deck], null, folders, "all")
    expect(useNoteTransfer.getState().target).toMatchObject({ direction: "import", dropped: [page, deck], context: "all" })
    expect(useNoteTransfer.getState().target?.destination).toBeUndefined()
  })
})
