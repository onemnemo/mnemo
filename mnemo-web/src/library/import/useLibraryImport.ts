import { useRef, useState } from "react"

import { ApiError } from "@/api/client"
import { describeError } from "@/api/error-copy"
import type {
  ConflictPolicy,
  MindmapTransferUploadDto,
  NoteTransferUploadDto,
  TransferUploadDto,
} from "@/api/types"
import { dedupeKey, packageTooNew, type PickedFile, type QueuedImport } from "@/components/transfer/import-queue"
import type { ImportResultLike } from "@/components/transfer/import-result"
import { useImportQueue, type ImportOutcome } from "@/components/transfer/useImportQueue"
import { cancelCsvImport, importCsv, uploadCsv, type CsvUpload } from "@/databases/import/api"
import { csvErrorCopy, onCsvRowsWritten, titleOfFile } from "@/databases/import/csv"
import { discardUpload, runImport, uploadTransferFile } from "@/flashcards/transfer/api"
import type { TranslateFn } from "@/i18n/types"
import { transferWarningText } from "@/lib/transfer-warnings"
import { discardMindmapUpload, runMindmapImport, uploadMindmapTransferFile } from "@/mindmap/transfer/api"
import { discardNoteUpload, uploadNoteTransferFile } from "@/notes/transfer/api"

import { describeCardsUpload, describeMapUpload, describeNoteUpload, stagePackage, type PackageUploadDto } from "./api"
import { canSwitch, isPackage, PAYLOAD_OF, SINKS, sinksFor, switchedSink, type ImportContext, type Sink } from "./route"

export interface SinkRow extends QueuedImport {
  formatName?: string
  /** Pages, cards or maps the file holds. Null when only the import knows. */
  count?: number | null
  columns?: number
  rows?: number
}

export interface ImportRow {
  key: string
  name: string
  path?: string
  sizeBytes: number
  status: QueuedImport["status"]
  notes?: QueuedImport["notes"]
  /** The parts that will import. */
  parts: { sink: Sink; row: SinkRow }[]
  /** The sink a CSV goes to. Null unless it can go to either. */
  switchable: Sink | null
}

interface DatabaseResult extends ImportResultLike {
  importedDatabases: number
  openNoteIds: string[]
  /** Lines for the notice. A database warning or failure is a translated sentence, not a transfer warning. */
  lines: string[]
}

export interface SinkResult extends ImportResultLike {
  importedNotes?: number
  importedCards?: number
  importedMaps?: number
  importedDatabases?: number
  openNoteId?: string | null
  openNoteIds?: string[]
  lines?: string[]
}

const fromNote = (key: string, upload: NoteTransferUploadDto): SinkRow => ({
  key,
  name: upload.fileName,
  sizeBytes: upload.sizeBytes,
  status: upload.canImport ? "ready" : "rejected",
  uploadId: upload.uploadId,
  formatId: upload.formatId,
  formatName: upload.formatName,
  count: upload.noteCount,
  notes: upload.warnings.length > 0 ? upload.warnings : undefined,
  evidence: upload.evidence ?? undefined,
})

const fromCards = (key: string, upload: TransferUploadDto): SinkRow => ({
  ...fromNote(key, { ...upload, noteCount: upload.cardCount }),
})

const fromMap = (key: string, upload: MindmapTransferUploadDto): SinkRow => ({
  ...fromNote(key, { ...upload, noteCount: upload.mapCount }),
})

// No size in the patch. The duplicate check needs the picked file's size.
const fromCsv = (key: string, upload: CsvUpload): Partial<SinkRow> => ({
  key,
  name: upload.fileName,
  status: "ready",
  uploadId: upload.uploadId,
  columns: upload.columns.length,
  rows: upload.rowCount,
})

/**
 * A package part is worth importing unless its payload is too new, or the evidence shows the package has none.
 * A package the Host could not inspect has no evidence and still imports.
 */
function usablePart(sink: Sink, row: SinkRow): boolean {
  if (row.status !== "ready") return false
  if (sink === "database" || !isPackage(row.name)) return true
  if (packageTooNew(row, PAYLOAD_OF[sink])) return false
  return !row.evidence || row.evidence.payloads.some((payload) => payload.payloadType === PAYLOAD_OF[sink])
}

export function rowsOf(order: readonly string[], parts: readonly { sink: Sink; row: SinkRow }[]): ImportRow[] {
  const byGroup = new Map<string, { sink: Sink; row: SinkRow }[]>()
  for (const part of parts) {
    const group = part.row.group ?? part.row.key
    const list = byGroup.get(group)
    if (list) list.push(part)
    else byGroup.set(group, [part])
  }
  const rows: ImportRow[] = []
  for (const group of order) {
    const list = byGroup.get(group)
    if (!list) continue
    const first = list[0].row
    const usable = list.filter((part) => usablePart(part.sink, part.row))
    const uploading = list.some((part) => part.row.status === "uploading")
    // A package may be refused by one module and read by another. The refusals only show when nothing reads it.
    const shown = usable.length > 0 ? usable : list
    const status = uploading ? "uploading" : usable.length > 0 ? "ready" : "rejected"
    const reason = shown.find((part) => part.row.status === "rejected" && part.row.notes)?.row.notes
    rows.push({
      key: group,
      name: first.name,
      path: first.path,
      sizeBytes: first.sizeBytes,
      status,
      notes: status === "rejected" ? (reason ?? first.notes) : first.notes,
      parts: shown,
      switchable: canSwitch(first.name) && list.length === 1 ? list[0].sink : null,
    })
  }
  return rows
}

export function useLibraryImport({
  context,
  t,
  onEdit,
}: {
  context: ImportContext
  t: TranslateFn
  onEdit?: () => void
}) {
  const failureNote = (error: unknown, name: string) => describeError(t, error) ?? t("Common", "TransferUnreadableFile", { 0: name })
  const databaseNote = (error: unknown, name: string) =>
    error instanceof ApiError && error.code === "databases_sync_on"
      ? t("NotesEditor", "DatabaseSyncOnToast")
      : (describeError(t, error, csvErrorCopy(t)) ?? t("Common", "TransferUnreadableFile", { 0: name }))

  // A file several modules read is staged once. Each module then describes its own part of it. The Host deletes
  // the file once every module that described it is done.
  const shared = useRef(new Map<string, Promise<PackageUploadDto> | null>())
  const staged = (group: string, file: File) => {
    let pending = shared.current.get(group)
    if (!pending) {
      pending = stagePackage(file)
      shared.current.set(group, pending)
    }
    return pending
  }
  const viaShared =
    <U,>(upload: (file: File) => Promise<U>, describe: (uploadId: string) => Promise<U>) =>
    (file: File, group?: string) =>
      group !== undefined && shared.current.has(group) ? staged(group, file).then(({ uploadId }) => describe(uploadId)) : upload(file)

  const accepts = () => true
  const queues = {
    notes: useImportQueue({
      upload: viaShared(uploadNoteTransferFile, describeNoteUpload),
      discard: discardNoteUpload,
      toRow: fromNote,
      accepts,
      failureNote,
      onEdit,
    }),
    cards: useImportQueue({
      upload: viaShared(uploadTransferFile, describeCardsUpload),
      discard: discardUpload,
      toRow: fromCards,
      accepts,
      failureNote,
      onEdit,
    }),
    maps: useImportQueue({
      upload: viaShared(uploadMindmapTransferFile, describeMapUpload),
      discard: discardMindmapUpload,
      toRow: fromMap,
      accepts,
      failureNote,
      onEdit,
    }),
    database: useImportQueue<CsvUpload, SinkRow>({ upload: uploadCsv, discard: cancelCsvImport, toRow: fromCsv, accepts, failureNote: databaseNote, onEdit }),
  } satisfies Record<Sink, unknown>

  // The picked file is kept so a CSV can be sent again when its kind changes.
  const groups = useRef(new Map<string, PickedFile>())
  const [order, setOrder] = useState<string[]>([])
  const [refused, setRefused] = useState<string[]>([])
  const [empty, setEmpty] = useState(false)
  const [stageTotal, setStageTotal] = useState<number | null>(null)
  const [rowProgress, setRowProgress] = useState<{ done: number; total: number } | null>(null)

  const parts = SINKS.flatMap((sink) => queues[sink].queue.map((row) => ({ sink, row: row as SinkRow })))
  const rows = rowsOf(order, parts)

  const add = (picked: readonly PickedFile[]) => {
    setEmpty(picked.length === 0)
    const bySink: Record<Sink, PickedFile[]> = { notes: [], cards: [], maps: [], database: [] }
    const turnedAway: string[] = []
    const added: string[] = []
    // Checked across every queue because a CSV can have been sent to another one than it starts in.
    const listed = new Set(parts.map(({ row }) => dedupeKey(row.path ?? "", row.name, row.sizeBytes)))
    for (const entry of picked) {
      const sinks = sinksFor(entry.file.name, context)
      if (sinks.length === 0) {
        turnedAway.push(entry.file.name)
        continue
      }
      const id = dedupeKey(entry.path, entry.file.name, entry.file.size)
      if (listed.has(id)) continue
      listed.add(id)
      const group = crypto.randomUUID()
      groups.current.set(group, { ...entry, group })
      if (sinks.length > 1) shared.current.set(group, null)
      added.push(group)
      for (const sink of sinks) bySink[sink].push({ ...entry, group })
    }
    setRefused(turnedAway)
    if (added.length > 0) setOrder((current) => [...current, ...added])
    for (const sink of SINKS) if (bySink[sink].length > 0) queues[sink].add(bySink[sink])
  }

  const remove = (group: string) => {
    for (const sink of SINKS) {
      for (const row of queues[sink].queue) if (row.group === group) queues[sink].remove(row.key)
    }
    groups.current.delete(group)
    shared.current.delete(group)
    setOrder((current) => current.filter((key) => key !== group))
  }

  // The row keeps its place. The old part is discarded through its own sink and the file goes to the other.
  const switchKind = (group: string) => {
    const picked = groups.current.get(group)
    const row = rows.find((candidate) => candidate.key === group)
    if (!picked || !row?.switchable) return
    const from = row.switchable
    for (const queued of queues[from].queue) if (queued.group === group) queues[from].remove(queued.key)
    queues[switchedSink(from)].add([picked])
  }

  const uploading = rows.some((row) => row.status === "uploading")

  // When a chunk imports nothing its files stay in the list. Each shows the errors that name it. A file that
  // no error names shows all of them.
  const failedReason = (result: SinkResult): ((name: string) => string) | null => {
    if (result.succeededFiles > 0 || result.failedFiles === 0) return null
    const text = (errors: SinkResult["errors"]) =>
      [...errors.map((error) => transferWarningText(t, error)), ...(result.lines ?? [])].join("\n") || t("Common", "ImportFailedTitle")
    return (name) => {
      const own = result.errors.filter((error) => error.params.fileName === name)
      return text(own.length > 0 ? own : result.errors)
    }
  }

  const runDatabase = async (batch: SinkRow[], folderId: string | null): Promise<DatabaseResult> => {
    const result: DatabaseResult = { succeededFiles: 0, failedFiles: 0, warnings: [], errors: [], importedDatabases: 0, openNoteIds: [], lines: [] }
    for (const row of batch) {
      const uploadId = row.uploadId!
      setRowProgress({ done: 0, total: row.rows ?? 0 })
      const stop = onCsvRowsWritten(uploadId, setRowProgress)
      try {
        const imported = await importCsv({ uploadId, folderId, title: titleOfFile(row.name) })
        result.succeededFiles += 1
        result.importedDatabases += 1
        result.openNoteIds.push(imported.hostNoteId)
        result.lines.push(...imported.warnings.map((warning) => t("NotesEditor", warning)))
      } catch (error) {
        result.failedFiles += 1
        result.lines.push(`${row.name}: ${databaseNote(error, row.name)}`)
      } finally {
        stop()
        setRowProgress(null)
      }
    }
    return result
  }

  const importAll = async ({
    policy,
    folderId,
    runNotes,
  }: {
    policy: ConflictPolicy
    folderId: string | null
    /** Left out by a dialog that takes no notes. */
    runNotes?: (rows: SinkRow[]) => Promise<SinkResult>
  }): Promise<{ sink: Sink; outcome: ImportOutcome<SinkResult> }[]> => {
    // Parts a package cannot fill are dropped first. Their modules are then not called for nothing.
    const skipped: string[] = []
    for (const sink of SINKS) {
      for (const row of queues[sink].queue) {
        if (row.status !== "ready" || usablePart(sink, row as SinkRow)) continue
        if (sink !== "database" && packageTooNew(row, PAYLOAD_OF[sink])) {
          skipped.push(`${row.name}: ${t("Common", "TransferEvidenceTooNew")}`)
        }
        queues[sink].remove(row.key, true)
      }
    }
    const ready = (sink: Sink) => queues[sink].queue.filter((row) => usablePart(sink, row as SinkRow)).length
    setStageTotal(rows.filter((row) => row.status === "ready").length)
    const runners: Partial<Record<Sink, (rows: SinkRow[]) => Promise<SinkResult>>> = {
      notes: runNotes,
      cards: (batch) => runImport({ uploadIds: batch.map((row) => row.uploadId!), conflictPolicy: policy, targetFolderId: folderId }),
      maps: (batch) => runMindmapImport({ uploadIds: batch.map((row) => row.uploadId!), conflictPolicy: policy, targetFolderId: folderId }),
      database: (batch) => runDatabase(batch, folderId),
    }
    const outcomes: { sink: Sink; outcome: ImportOutcome<SinkResult> }[] = []
    try {
      for (const sink of SINKS) {
        const run = runners[sink]
        if (!run || ready(sink) === 0) continue
        const outcome = await queues[sink].importReady((batch) => run(batch as SinkRow[]), failedReason)
        outcomes.push({ sink, outcome })
        if (outcome.closed) break
      }
    } finally {
      setStageTotal(null)
    }
    if (skipped.length > 0 && outcomes.length > 0) {
      const lines: SinkResult = { succeededFiles: 0, failedFiles: 0, warnings: [], errors: [], lines: skipped }
      outcomes.push({ sink: outcomes[0].sink, outcome: { results: [lines], error: null, unsent: 0, closed: false } })
    }
    return outcomes
  }

  // Counted in files, not module parts. A file is done once none of its parts is left to send.
  const progress =
    stageTotal === null ? null : { done: Math.max(0, stageTotal - rows.filter((row) => row.status === "ready").length), total: stageTotal }

  return {
    rows,
    queues,
    add,
    remove,
    switchKind,
    importAll,
    uploading,
    refused,
    empty,
    overflow: Object.values(queues).some((queue) => queue.overflow),
    progress,
    rowProgress,
  }
}

export type LibraryImport = ReturnType<typeof useLibraryImport>

/** Sums every module's result to show one notice for the whole import. */
export function mergeOutcomes(
  t: TranslateFn,
  outcomes: readonly { sink: Sink; outcome: ImportOutcome<SinkResult> }[],
): { result: SinkResult | null; extra: string[]; closed: boolean } {
  const extra: string[] = []
  let result: SinkResult | null = null
  const sum = (next: SinkResult) => {
    result = result ? added(result, normalised(next)) : normalised(next)
  }
  for (const { outcome } of outcomes) {
    outcome.results.forEach(sum)
    if (outcome.error !== null) {
      const failure = describeError(t, outcome.error)
      if (failure) extra.push(failure)
      sum({ succeededFiles: 0, failedFiles: outcome.unsent, warnings: [], errors: [] })
    }
  }
  return { result, extra, closed: outcomes.some(({ outcome }) => outcome.closed) }
}

function normalised(result: SinkResult): SinkResult {
  const { openNoteId, ...rest } = result
  return { ...rest, openNoteIds: [...(result.openNoteIds ?? []), ...(openNoteId ? [openNoteId] : [])], lines: result.lines ?? [] }
}

const COUNTS = ["succeededFiles", "failedFiles", "importedNotes", "importedCards", "importedMaps", "importedDatabases"] as const

function added(sum: SinkResult, next: SinkResult): SinkResult {
  const merged: SinkResult = { ...sum }
  for (const key of COUNTS) {
    if (next[key] !== undefined) merged[key] = (sum[key] ?? 0) + (next[key] ?? 0)
  }
  merged.warnings = [...sum.warnings, ...next.warnings]
  merged.errors = [...sum.errors, ...next.errors]
  merged.lines = [...(sum.lines ?? []), ...(next.lines ?? [])]
  merged.openNoteIds = [...(sum.openNoteIds ?? []), ...(next.openNoteIds ?? [])]
  return merged
}
