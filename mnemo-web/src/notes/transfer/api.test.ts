import { expect, it, vi } from "vitest"

import { saveServerExport } from "@/api/export-file"
import { registerOpenNote } from "@/notes/save/open-note"
import { runNoteExport } from "./api"

vi.mock("@/api/export-file", () => ({ exportRequest: vi.fn(), saveServerExport: vi.fn() }))

it("saves every open note before the host reads them for an export", async () => {
  const steps: string[] = []
  vi.mocked(saveServerExport).mockImplementation(async () => {
    steps.push("export")
    return { status: "downloaded" }
  })
  const save = (id: string) => async () => {
    await Promise.resolve()
    steps.push(id)
  }
  const unregister = [registerOpenNote("page", save("page")), registerOpenNote("subpage", save("subpage"))]

  await runNoteExport({ formatId: "notes.mnemo", noteIds: ["page"], folderIds: [] }, { fileName: "a.mnemo" } as never, vi.fn())
  for (const stop of unregister) stop()
  expect(steps).toEqual(["page", "subpage", "export"])
})
