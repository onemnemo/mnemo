// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/api/client"
import type { PackageEvidenceDto } from "@/api/types"
import { cancelCsvImport, importCsv, uploadCsv } from "@/databases/import/api"
import { discardUpload, runImport, uploadTransferFile } from "@/flashcards/transfer/api"
import { discardMindmapUpload, runMindmapImport, uploadMindmapTransferFile } from "@/mindmap/transfer/api"
import { discardNoteUpload, uploadNoteTransferFile } from "@/notes/transfer/api"

import { importConflicts } from "./conflicts"
import { describeCardsUpload, describeMapUpload, describeNoteUpload, stagePackage } from "./api"
import { describeImport } from "./describe"
import { announceLibraryImport } from "./finish"
import { acceptedExtensions, canSwitch, sinksFor } from "./route"
import { useLibraryImport, type LibraryImport } from "./useLibraryImport"

vi.mock("@/notes/transfer/api", () => ({ uploadNoteTransferFile: vi.fn(), discardNoteUpload: vi.fn() }))
vi.mock("@/flashcards/transfer/api", () => ({ uploadTransferFile: vi.fn(), discardUpload: vi.fn(), runImport: vi.fn() }))
vi.mock("@/mindmap/transfer/api", () => ({
  uploadMindmapTransferFile: vi.fn(),
  discardMindmapUpload: vi.fn(),
  runMindmapImport: vi.fn(),
}))
vi.mock("./api", () => ({
  stagePackage: vi.fn(),
  describeNoteUpload: vi.fn(),
  describeCardsUpload: vi.fn(),
  describeMapUpload: vi.fn(),
}))
vi.mock("@/stores/toast", () => ({ toast: { success: vi.fn(), warning: vi.fn(), info: vi.fn() } }))
vi.mock("@/databases/import/api", () => ({
  uploadCsv: vi.fn(),
  importCsv: vi.fn(),
  cancelCsvImport: vi.fn(),
  CSV_IMPORT_PROGRESS_EVENT: "database-import-progress",
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const t = (_ns: string, key: string, params?: Record<string, unknown>) =>
  params && "count" in params ? `${String(params.count)} ${key}` : key

const file = (name: string) => new File(["x"], name)

function evidence(...payloads: [string, number][]): PackageEvidenceDto {
  return {
    kind: "export",
    collectionId: null,
    fromThisCollection: false,
    createdAtUtc: null,
    createdByAppVersion: null,
    canRead: true,
    payloads: payloads.map(([payloadType, inPackage]) => ({
      payloadType,
      payloadVersion: 1,
      supportedPayloadVersion: 1,
      canRead: true,
      inPackage,
      alreadyHere: 0,
      newHere: inPackage,
      missingFromPackage: 0,
      replaceWouldDiscard: 0,
    })),
  }
}

const upload = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  uploadId: id,
  fileName: name,
  sizeBytes: 1,
  formatId: "x",
  formatName: "X",
  canImport: true,
  warnings: [],
  ...extra,
})

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

let root: Root
let host: HTMLDivElement
let current: LibraryImport

function Harness({ context }: { context: "all" | "notes" | "decks" }) {
  current = useLibraryImport({ context, t: t as never })
  return null
}

function mount(context: "all" | "notes" | "decks" = "all") {
  act(() => root.render(<Harness context={context} />))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(stagePackage).mockResolvedValue({ uploadId: "p1", fileName: "b.mnemo", sizeBytes: 1 })
  host = document.createElement("div")
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
})

describe("routing", () => {
  it("sends each file to the modules that read it", () => {
    expect(sinksFor("a.md", "all")).toEqual(["notes"])
    expect(sinksFor("a.mnemo", "all")).toEqual(["notes", "cards", "maps"])
    expect(sinksFor("a.mnemo", "decks")).toEqual(["cards"])
    expect(sinksFor("a.CSV", "all")).toEqual(["database"])
    expect(sinksFor("a.csv", "notes")).toEqual(["database"])
    expect(sinksFor("a.csv", "decks")).toEqual(["cards"])
    expect(sinksFor("a.md", "decks")).toEqual([])
    expect(sinksFor("a.tsv", "decks")).toEqual([])
    expect(sinksFor("a.txt", "all")).toEqual([])
  })

  it("lets only a CSV change kind", () => {
    expect(canSwitch("a.csv")).toBe(true)
    expect(canSwitch("a.tsv")).toBe(false)
    expect(acceptedExtensions("decks")).toEqual([".mnemo", ".apkg", ".colpkg", ".csv"])
  })
})

describe("the import queue for all", () => {
  it("keeps the parts of a package that a module can read and says what it holds", async () => {
    const pack = evidence(["flashcards", 3])
    vi.mocked(describeNoteUpload).mockResolvedValue({
      ...upload("n1", "b.mnemo", { canImport: false, noteCount: null, warnings: [{ key: "PackageMissingNotesPayload", params: {} }] }),
    } as never)
    vi.mocked(describeCardsUpload).mockResolvedValue(upload("c1", "b.mnemo", { cardCount: null, evidence: pack }) as never)
    vi.mocked(describeMapUpload).mockResolvedValue(upload("m1", "b.mnemo", { mapCount: null, evidence: pack }) as never)
    mount()

    act(() => current.add([{ file: file("b.mnemo"), path: "" }]))
    await flush()

    expect(current.rows).toHaveLength(1)
    expect(current.rows[0].status).toBe("ready")
    expect(current.rows[0].parts.map((part) => part.sink)).toEqual(["cards"])
    expect(describeImport(t as never, current.rows[0])).toBe("3 ImportDecks")
  })

  it("shows a CSV as a database and sends it to cards when switched", async () => {
    vi.mocked(uploadCsv).mockResolvedValue({ uploadId: "d1", fileName: "r.csv", rowCount: 2, columns: [{ name: "a", type: "title" }], warnings: [] })
    vi.mocked(uploadTransferFile).mockResolvedValue(upload("c1", "r.csv", { cardCount: 2 }) as never)
    mount()

    act(() => current.add([{ file: file("r.csv"), path: "" }]))
    await flush()
    expect(current.rows[0].switchable).toBe("database")
    expect(describeImport(t as never, current.rows[0])).toBe("1 ImportColumns, 2 DatabaseCsvRows")

    act(() => current.switchKind(current.rows[0].key))
    await flush()

    expect(cancelCsvImport).toHaveBeenCalledWith("d1")
    expect(current.rows).toHaveLength(1)
    expect(current.rows[0].switchable).toBe("cards")
    expect(describeImport(t as never, current.rows[0])).toBe("2 ImportCards")
  })

  it("lists a CSV once when it is added again after its kind changed", async () => {
    vi.mocked(uploadCsv).mockResolvedValue({ uploadId: "d1", fileName: "a.csv", columns: [], rowCount: 1 } as never)
    vi.mocked(uploadTransferFile).mockResolvedValue(upload("c1", "a.csv", { cardCount: 1 }) as never)
    mount()
    act(() => current.add([{ file: file("a.csv"), path: "" }]))
    await flush()
    act(() => current.switchKind(current.rows[0].key))
    await flush()

    act(() => current.add([{ file: file("a.csv"), path: "" }]))
    await flush()

    expect(current.rows).toHaveLength(1)
    expect(current.rows[0].switchable).toBe("cards")
    act(() => current.switchKind(current.rows[0].key))
    await flush()
    expect(current.rows).toHaveLength(1)
  })

  it("discards a database upload that finishes after the row was switched", async () => {
    let finish: (value: unknown) => void = () => {}
    vi.mocked(uploadCsv).mockReturnValue(new Promise((resolve) => (finish = resolve)) as never)
    vi.mocked(uploadTransferFile).mockResolvedValue(upload("c1", "r.csv", { cardCount: 2 }) as never)
    mount()

    act(() => current.add([{ file: file("r.csv"), path: "" }]))
    act(() => current.switchKind(current.rows[0].key))
    await flush()
    finish({ uploadId: "late", fileName: "r.csv", rowCount: 2, columns: [], warnings: [] })
    await flush()

    expect(cancelCsvImport).toHaveBeenCalledWith("late")
    expect(current.rows.map((row) => row.switchable)).toEqual(["cards"])
  })

  it("keeps the kind menu on a CSV the database refused, so it can go to cards", async () => {
    vi.mocked(uploadCsv).mockRejectedValue(new ApiError("Sync is on.", 403, "databases_sync_on"))
    mount()

    act(() => current.add([{ file: file("r.csv"), path: "" }]))
    await flush()

    expect(current.rows[0].status).toBe("rejected")
    expect(current.rows[0].switchable).toBe("database")
  })

  it("imports the other CSV files when one fails", async () => {
    vi.mocked(uploadCsv)
      .mockResolvedValueOnce({ uploadId: "d1", fileName: "a.csv", rowCount: 1, columns: [], warnings: [] })
      .mockResolvedValueOnce({ uploadId: "d2", fileName: "b.csv", rowCount: 1, columns: [], warnings: [] })
    vi.mocked(importCsv)
      .mockRejectedValueOnce(new ApiError("Empty.", 400, "csv_empty"))
      .mockResolvedValueOnce({ databaseId: "x", hostNoteId: "page", rowCount: 1, warnings: [] })
    mount()

    act(() => current.add([{ file: file("a.csv"), path: "" }, { file: file("b.csv"), path: "" }]))
    await flush()
    let outcomes: Awaited<ReturnType<LibraryImport["importAll"]>> = []
    await act(async () => {
      outcomes = await current.importAll({ policy: "KeepBoth", folderId: "f", runNotes: vi.fn() })
    })

    expect(importCsv).toHaveBeenCalledTimes(2)
    expect(importCsv).toHaveBeenLastCalledWith({ uploadId: "d2", folderId: "f", title: "b" })
    const result = outcomes[0].outcome.results[0]
    expect(result).toMatchObject({ succeededFiles: 1, failedFiles: 1, importedDatabases: 1, openNoteIds: ["page"] })
  })

  it("discards every staged upload through its own module when the dialog closes", async () => {
    vi.mocked(uploadCsv).mockResolvedValue({ uploadId: "d1", fileName: "r.csv", rowCount: 1, columns: [], warnings: [] })
    vi.mocked(uploadTransferFile).mockResolvedValue(upload("c1", "a.apkg", { cardCount: 1 }) as never)
    vi.mocked(uploadNoteTransferFile).mockResolvedValue(upload("n1", "a.md", { noteCount: 1 }) as never)
    mount()

    act(() => current.add([{ file: file("r.csv"), path: "" }, { file: file("a.apkg"), path: "" }, { file: file("a.md"), path: "" }]))
    await flush()
    act(() => root.unmount())
    root = createRoot(host)

    expect(cancelCsvImport).toHaveBeenCalledWith("d1")
    expect(discardUpload).toHaveBeenCalledWith("c1")
    expect(discardNoteUpload).toHaveBeenCalledWith("n1")
    expect(discardMindmapUpload).not.toHaveBeenCalled()
  })

  it("turns away a file no module reads", () => {
    mount("decks")
    act(() => current.add([{ file: file("a.md"), path: "" }]))
    expect(current.refused).toEqual(["a.md"])
    expect(current.rows).toEqual([])
  })
})

describe("packages and the run", () => {
  it("imports a package the Host could not inspect", async () => {
    vi.mocked(uploadTransferFile).mockResolvedValue(upload("c1", "b.mnemo", { cardCount: 5 }) as never)
    mount("decks")

    act(() => current.add([{ file: file("b.mnemo"), path: "" }]))
    await flush()

    expect(current.rows[0].status).toBe("ready")
    expect(describeImport(t as never, current.rows[0])).toBe("5 ImportCards")
  })

  it("runs notes, then cards, then maps, and drops the parts a package cannot fill without a word to the policy", async () => {
    const pack = evidence(["notes", 2], ["flashcards", 1])
    const edits = vi.fn()
    vi.mocked(describeNoteUpload).mockResolvedValue(upload("n1", "b.mnemo", { noteCount: 2, evidence: pack }) as never)
    vi.mocked(describeCardsUpload).mockResolvedValue(upload("c1", "b.mnemo", { cardCount: null, evidence: pack }) as never)
    vi.mocked(describeMapUpload).mockResolvedValue(upload("m1", "b.mnemo", { mapCount: null, evidence: pack }) as never)
    const order: string[] = []
    const runNotes = vi.fn(async () => {
      order.push("notes")
      return { succeededFiles: 1, failedFiles: 0, warnings: [], errors: [], importedNotes: 2 }
    })
    vi.mocked(runImport).mockImplementation(async () => {
      order.push("cards")
      return { succeededFiles: 1, failedFiles: 0, warnings: [], errors: [], importedCards: 4 }
    })
    function Watched() {
      current = useLibraryImport({ context: "all", t: t as never, onEdit: edits })
      return null
    }
    act(() => root.render(<Watched />))
    act(() => current.add([{ file: file("b.mnemo"), path: "" }]))
    await flush()
    edits.mockClear()

    await act(async () => {
      await current.importAll({ policy: "Replace", folderId: null, runNotes })
    })

    expect(order).toEqual(["notes", "cards"])
    expect(runMindmapImport).not.toHaveBeenCalled()
    expect(discardMindmapUpload).toHaveBeenCalledWith("m1")
    expect(edits).not.toHaveBeenCalled()
  })
})

describe("a package for every module", () => {
  it("uploads once and lets each module read its own part", async () => {
    const pack = evidence(["notes", 2], ["flashcards", 1], ["mindmaps", 1])
    vi.mocked(describeNoteUpload).mockResolvedValue(upload("p1", "b.mnemo", { noteCount: 2, evidence: pack }) as never)
    vi.mocked(describeCardsUpload).mockResolvedValue(upload("p1", "b.mnemo", { cardCount: null, evidence: pack }) as never)
    vi.mocked(describeMapUpload).mockResolvedValue(upload("p1", "b.mnemo", { mapCount: null, evidence: pack }) as never)
    mount()

    act(() => current.add([{ file: file("b.mnemo"), path: "" }]))
    await flush()

    expect(stagePackage).toHaveBeenCalledTimes(1)
    expect(uploadNoteTransferFile).not.toHaveBeenCalled()
    expect(uploadTransferFile).not.toHaveBeenCalled()
    expect(uploadMindmapTransferFile).not.toHaveBeenCalled()
    for (const read of [describeNoteUpload, describeCardsUpload, describeMapUpload]) expect(read).toHaveBeenCalledWith("p1")
    expect(describeImport(t as never, current.rows[0])).toBe("2 ImportPages, 1 ImportDecks, 1 ImportMaps")

    act(() => current.remove(current.rows[0].key))
    expect(discardNoteUpload).toHaveBeenCalledWith("p1")
    expect(discardUpload).toHaveBeenCalledWith("p1")
    expect(discardMindmapUpload).toHaveBeenCalledWith("p1")
  })

  it("rejects every part when the package could not be staged", async () => {
    vi.mocked(stagePackage).mockRejectedValue(new ApiError("Down.", 500))
    mount()

    act(() => current.add([{ file: file("b.mnemo"), path: "" }]))
    await flush()

    expect(stagePackage).toHaveBeenCalledTimes(1)
    expect(current.rows[0].status).toBe("rejected")
    expect(current.rows[0].parts.map((part) => part.row.status)).toEqual(["rejected", "rejected", "rejected"])
  })

  it("uploads once under StrictMode and keeps the staged file", async () => {
    const pack = evidence(["notes", 1], ["flashcards", 1])
    vi.mocked(describeNoteUpload).mockResolvedValue(upload("p1", "b.mnemo", { noteCount: 1, evidence: pack }) as never)
    vi.mocked(describeCardsUpload).mockResolvedValue(upload("p1", "b.mnemo", { cardCount: null, evidence: pack }) as never)
    vi.mocked(describeMapUpload).mockResolvedValue(upload("p1", "b.mnemo", { mapCount: null, evidence: pack }) as never)
    act(() =>
      root.render(
        <StrictMode>
          <Harness context="all" />
        </StrictMode>,
      ),
    )

    act(() => current.add([{ file: file("b.mnemo"), path: "" }]))
    await flush()

    expect(stagePackage).toHaveBeenCalledTimes(1)
    expect(current.rows[0].status).toBe("ready")
    expect(discardNoteUpload).not.toHaveBeenCalled()
    expect(discardUpload).not.toHaveBeenCalled()
  })
})

describe("the import notice", () => {
  const outcome = (result: Record<string, unknown>) => ({
    results: [{ warnings: [], errors: [], ...result }],
    error: null,
    unsent: 0,
    closed: false,
  })

  it("sums every module and opens the page when the import made exactly one", () => {
    const told = announceLibraryImport(t as never, [
      { sink: "database", outcome: outcome({ succeededFiles: 1, failedFiles: 0, importedDatabases: 1, openNoteIds: ["page"] }) as never },
    ])
    expect(told).toEqual({ told: true, open: "page" })

    const many = announceLibraryImport(t as never, [
      { sink: "notes", outcome: outcome({ succeededFiles: 1, failedFiles: 0, importedNotes: 1, openNoteId: "a" }) as never },
      { sink: "cards", outcome: outcome({ succeededFiles: 1, failedFiles: 0, importedCards: 3 }) as never },
    ])
    expect(many).toEqual({ told: true, open: null })
  })

  it("keeps the dialog open when nothing went in", () => {
    const told = announceLibraryImport(t as never, [
      { sink: "notes", outcome: { results: [], error: new ApiError("Bad.", 400), unsent: 3, closed: false } },
    ])
    expect(told.told).toBe(false)
  })
})

describe("conflicts", () => {
  it("counts each part of a package for its own payload only, and names the file once", async () => {
    const pack = evidence(["notes", 2], ["flashcards", 1])
    pack.payloads[0].alreadyHere = 2
    pack.payloads[1].alreadyHere = 1
    vi.mocked(describeNoteUpload).mockResolvedValue(upload("n1", "b.mnemo", { noteCount: 2, evidence: pack }) as never)
    vi.mocked(describeCardsUpload).mockResolvedValue(upload("c1", "b.mnemo", { cardCount: null, evidence: pack }) as never)
    vi.mocked(describeMapUpload).mockResolvedValue(upload("m1", "b.mnemo", { mapCount: null, evidence: pack }) as never)
    mount()

    act(() => current.add([{ file: file("b.mnemo"), path: "" }]))
    await flush()
    const conflicts = importConflicts(current, new Set())

    expect(conflicts.count).toBe(3)
    expect([...conflicts.inLibrary]).toEqual([current.rows[0].key])
    expect(conflicts.rows).toBe(1)
  })
})
