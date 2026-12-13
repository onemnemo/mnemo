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
  it("sends each format to the importer that reads it", () => {
    expect(kindOfDrop([file("a.md")], "deck")).toBe("note")
    expect(kindOfDrop([directory], "deck")).toBe("note")
    expect(kindOfDrop([file("a.APKG")], "all")).toBe("deck")
    expect(kindOfDrop([file("a.csv")], "note")).toBe("deck")
  })

  it("sends a package to the kind on screen and to notes when several are", () => {
    expect(kindOfDrop([file("a.mnemo")], "map")).toBe("map")
    expect(kindOfDrop([file("a.mnemo")], "all")).toBe("note")
    expect(kindOfDrop([file("a.mnemo"), file("b.apkg")], "map")).toBe("deck")
  })

  it("opens the importer with the files and the folder they were dropped on", () => {
    const folders: LibraryFolder[] = [
      { id: "a", name: "Biology", parentId: null, order: 0 },
      { id: "b", name: "Lectures", parentId: "a", order: 0 },
    ]
    const deck = file("cells.apkg")
    importDropped([deck], folders[1], folders, "all")
    expect(useTransfer.getState().target).toMatchObject({
      direction: "import",
      destination: { folderId: "b", label: "Biology / Lectures" },
      dropped: [deck],
    })
    const page = file("page.md")
    importDropped([page], null, folders, "all")
    expect(useNoteTransfer.getState().target).toMatchObject({ direction: "import", dropped: [page] })
    expect(useNoteTransfer.getState().target?.destination).toBeUndefined()
  })
})
